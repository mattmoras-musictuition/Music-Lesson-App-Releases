// ============================================================
// teacherCoverageDB.js — Supabase load/sync helpers for teacher_coverage
//
// Spec 2 Phase 1 cluster 4a — adds loadTeacherCoverageFromSupabase().
// Pure scaffolding wiring: App.js boot populates teacherCoverage state
// but no read/write site consumes it yet (4b/4c follow).
//
// syncTeacherCoverageToSupabase is deferred to cluster 9 (Add/Remove
// Staff UI), where lane mutations originate.
//
// Schema: scripts/diag/sql/spec-2-cluster-1-schema.sql, applied via
// Supabase dashboard during session 141 (7 May 2026). Project
// convention places schema on the dashboard, not in repo migrations
// (Phase 0 finding).
//
// Lane-ownership model (Spec 2 Phase 1):
//   - teacher_coverage row = lane = (school, day, teacher) tuple
//     as a first-class entity.
//   - Lessons reference lanes by bucket_id (added in cluster 4b/4c).
//   - Empty lanes are valid (Add-Staff-before-students workflow).
//   - Substitution arrives as a sibling lane_overrides table in
//     cluster 6.
//
// File-placement note:
//   The 16 existing *DB.js files in src/utils/ are the project
//   convention for Supabase read/write helpers. src/data/ is for
//   pipeline code (generators, parsers, export).
// ============================================================

import { supabase } from "../supabaseClient";
import { fetchAllRows } from "./supabasePaging";
import { uid, isPastWeek } from "./helpers";

// ── Shape converter ──────────────────────────────────────────

function fromRow(row) {
  return {
    id:         row.id,
    userId:     row.user_id    || "",
    schoolId:   row.school_id  || "",
    day:        row.day        || "",
    teacherId:  row.teacher_id || "",
    status:     row.status     || "active",
    // Nullable lane end-date (item 11). null = applies forever. When set to a
    // week-Monday "YYYY-MM-DD" string, the lane applies only up to and including
    // that week (see laneAppliesForWeek). Null-safe if the column is absent.
    effectiveTo: row.effective_to || null,
    notes:      row.notes      || null,
    createdAt:  row.created_at || "",
    updatedAt:  row.updated_at || "",
  };
}

// ── Load ─────────────────────────────────────────────────────

// Loads only active lanes. Archived lanes remain queryable by ID for
// historical lessons that still carry their bucket_id, but the boot
// loader's working set is the active lane fleet.
//
// RLS scopes to auth.uid() = user_id (per the cluster 1 schema policy);
// no client-side .eq("user_id", ...) filter needed.
// Cluster 9a (Q9 fix): created_at-asc tiebroken by id gives a stable
// "first-added on left" ordering — surfaced via cluster 8 chips and
// the dayLanes[0] default in getDayLaneTeacher / displayLessons /
// filteredLessons. Cluster 4a originally sorted by teacher_id as a
// placeholder before insertion order mattered.
export async function loadTeacherCoverageFromSupabase() {
  const { data, error } = await fetchAllRows(() => supabase
    .from("teacher_coverage")
    .select("*")
    .eq("status", "active")
    .order("school_id")
    .order("day")
    .order("created_at", { ascending: true }));
  if (error) throw error;
  return (data || []).map(fromRow);
}

// ── Lane history (v2.49.8) ───────────────────────────────────
// Archived lanes, same shape as the active loader. Kept OUT of teacherCoverage
// (Manage Staff, Dashboard, findLaneId and the remove handler must only ever
// see active lanes); consulted solely by getCardTeacherId's own-lane lookup so
// a lesson still resolves to its own lane's teacher after the lane is archived.
// Module-level so the ~20 getCardTeacherId callers need no new argument.
// Empty index = v2.49.7 behaviour (day-lane fallback for archived lanes).
export async function loadArchivedLanesFromSupabase() {
  const { data, error } = await fetchAllRows(() => supabase
    .from("teacher_coverage")
    .select("*")
    .eq("status", "archived")
    .order("school_id")
    .order("day")
    .order("created_at", { ascending: true }));
  if (error) throw error;
  return (data || []).map(fromRow);
}

let laneHistoryById = new Map();

// Replace the whole index (app load; tests).
export function setLaneHistory(lanes) {
  laneHistoryById = new Map((lanes || []).filter(l => l && l.id).map(l => [l.id, l]));
}

// Add or update one lane (archived in this session).
export function recordLaneHistory(lane) {
  if (lane && lane.id) laneHistoryById.set(lane.id, lane);
}

// Current index contents (tests save/restore around fixtures).
export function getLaneHistory() {
  return [...laneHistoryById.values()];
}

// A lane row by id: the active list first, then the history index.
export function findLaneById(teacherCoverage, laneId) {
  if (!laneId) return null;
  return (teacherCoverage || []).find(l => l.id === laneId) || laneHistoryById.get(laneId) || null;
}

/**
 * Lane assignment — one teacher covers one (school, day) on a recurring
 * basis. Empty lanes (no lessons referencing the lane yet) are valid and
 * represent declared coverage before students are enrolled.
 *
 * @typedef {Object} TeacherCoverage
 * @property {string} id         Lane row id. Text, generated client-side
 *                               via the uid() helper (8-char base36),
 *                               matching the project pattern for
 *                               teachers/schools/students/etc.
 * @property {string} userId     auth.users.id (uuid).
 * @property {string} schoolId   schools.id (text — 8-char base36 from
 *                               uid(), e.g. "ykam9z1j").
 * @property {string} day        Day name, restricted to Monday–Friday.
 * @property {string} teacherId  teachers.id (text — same shape as
 *                               schoolId).
 * @property {'active'|'archived'} status  Lane lifecycle. New lanes
 *                               default 'active'. Archive when a term
 *                               locks (Refinement C past-term cache)
 *                               or a teacher's coverage on this
 *                               (school, day) ends. Archived rows
 *                               remain queryable so historical lessons
 *                               can still resolve their bucket_id.
 * @property {string|null} notes Optional lane-level note (e.g.
 *                               "covers Tuesdays except week 5").
 * @property {string} createdAt  ISO timestamp; server default now().
 * @property {string} updatedAt  ISO timestamp; app-managed on every
 *                               upsert, mirroring teachersDB.js /
 *                               schoolsDB.js pattern.
 */

// ── Lookup helper ────────────────────────────────────────────

/**
 * Resolve the active lane id for a (school, day, teacher) tuple.
 * Returns null if no active lane covers that combination — consumers
 * MUST handle null (Phase 1 contract: missing-lane lessons skip with a
 * "no covering lane" reason and surface in the unscheduled array).
 *
 * @param {TeacherCoverage[]} teacherCoverage  All loaded lanes.
 * @param {string} schoolId
 * @param {string} day
 * v2.49.14 — optional `applies(lane)` narrows the match further. The default
 * accepts every active lane (unchanged — the weekly generator relies on an
 * end-dated lane staying usable in its last week). Adding a group to the
 * master passes `l => laneAppliesForWeek(l, null)` so an ended lane is skipped.
 *
 * @param {string} teacherId
 * @param {(lane: TeacherCoverage) => boolean} [applies]
 * @returns {string|null}
 */
export function findLaneId(teacherCoverage, schoolId, day, teacherId, applies = () => true) {
  const lane = (teacherCoverage || []).find(
    l => l.schoolId === schoolId &&
         l.day === day &&
         l.teacherId === teacherId &&
         l.status === "active" &&
         applies(l)
  );
  return lane ? lane.id : null;
}

/**
 * Lane applicability for a given week (item 11 — lane end-dating).
 *
 * A lane with no effectiveTo applies forever (unchanged behaviour). An end-dated
 * lane applies only up to and including its effectiveTo week:
 *   - current week (weekKey === effectiveTo) → applies (the lane stays live the
 *     week it was removed);
 *   - future weeks (weekKey > effectiveTo)   → excluded;
 *   - week-less MTT callers (weekKey null)   → excluded (the MTT shows the
 *     forward state, where the lane is gone);
 *   - past weeks (weekKey < effectiveTo)     → applies (past weeks resolve via
 *     frozenTeacherId anyway).
 * Comparison is a plain lexical "YYYY-MM-DD" compare, matching isPastWeek.
 *
 * @param {{effectiveTo?: string|null}} lane
 * @param {string|null} weekKey  Monday-anchored "YYYY-MM-DD", or null for MTT.
 */
export function laneAppliesForWeek(lane, weekKey) {
  return !lane.effectiveTo ? true : (!!weekKey && weekKey <= lane.effectiveTo);
}

/**
 * Read-side teacher resolution.
 *
 * Phase 1 (bucket_id direct) — canonical fast path:
 *   Cluster 6b1: override-first when week context provided (WTT callers) —
 *     a per-week (weekKey, bucketId) row in laneOverrides wins.
 *   Cluster 5a: lane-first lookup — bucket_id → teacher_coverage.
 *
 * Phase 2 (day-lane fallback) — Session 3 / C8:
 *   For cards without bucket_id (legacy MTT data pre-dating bucket_id
 *   stamping) OR cards whose bucket_id matches no lane row anywhere (active
 *   list or archived-lane history, v2.49.8), fall back to the first active
 *   lane at (lesson.schoolId, lesson.day).
 *   Same pattern as the enrichedCatchups mapper (commit c68a11b,
 *   SPEC_3_LANE_TEACHER_DISPLAY_ADDENDUM). Override-aware against the
 *   resolved lane's id when (laneOverrides, weekKey) are supplied.
 *
 * Returns null only when neither phase resolves a teacher. Does NOT fall
 * back to lesson.teacherId — both phases are lane-derived.
 *
 * laneOverrides + weekKey default to null so MTT callers (no week context)
 * keep the cluster 5a behaviour unchanged for resolved cards.
 *
 * Temporary-lanes resolver sweep: a trailing `temporaryLanes` arg lets the
 * per-card resolver see week-specific temp lanes the same way getDayLanes /
 * getDayLaneTeacher already do. Phase 1 falls back to a temp lane whose id ===
 * bucket_id (and whose weekKey matches); Phase 2's day-lane fallback unions
 * temp lanes via getDayLanes. Defaults to [] so MTT/week-less callers are
 * unaffected — temp lanes are only consulted when a weekKey is supplied.
 *
 * Frozen-teacher preference (2.12.0 batch) — for PAST weeks ONLY:
 *   Finished weeks must stop recomputing their teacher from today's lanes (a
 *   staff day-change otherwise reaches backwards and "unassigns" past lessons).
 *   Precedence for a past week: (1) a per-week override on THIS lesson's lane
 *   still wins — a recorded cover must keep showing the substitute; (2) else the
 *   lesson's stamped frozenTeacherId (the locked historical teacher) is used;
 *   (3) else fall through to the live lane logic below. Current/future weeks and
 *   weekKey-less (MTT) callers skip this block and resolve live as before, so
 *   they keep following the current setup until they age into the past.
 */
export function getCardTeacherId(lesson, teacherCoverage, laneOverrides = null, weekKey = null, temporaryLanes = []) {
  if (!Array.isArray(teacherCoverage)) return null;

  // Frozen-teacher preference — past weeks only (see doc comment above).
  if (weekKey && isPastWeek(weekKey)) {
    if (lesson?.bucket_id && Array.isArray(laneOverrides)) {
      const override = laneOverrides.find(o => o.weekKey === weekKey && o.bucketId === lesson.bucket_id);
      if (override?.overrideTeacherId) return override.overrideTeacherId; // (1) cover wins
    }
    if (lesson?.frozenTeacherId) return lesson.frozenTeacherId;            // (2) locked teacher
    // (3) no override, no stamp (e.g. unstamped band session) → fall through to live.
  }

  // Phase 1 — bucket_id direct resolution.
  if (lesson?.bucket_id) {
    if (Array.isArray(laneOverrides) && weekKey) {
      const override = laneOverrides.find(o => o.weekKey === weekKey && o.bucketId === lesson.bucket_id);
      if (override?.overrideTeacherId) return override.overrideTeacherId;
    }
    // v2.49.8 — own lane row, whatever its status or end date: the active
    // list first, then the archived-lane history. A lesson always shows its own
    // lane's teacher while that row exists (replaces the item 11 date-check,
    // which sent cards on ended lanes to the day-lane fallback).
    const lane = findLaneById(teacherCoverage, lesson.bucket_id);
    if (lane?.teacherId) return lane.teacherId;
    // Temp lane carrying this bucket_id — week-specific, so only when weekKey
    // matches. Searched only after the permanent set misses (same union order
    // as getDayLanes: permanent first, temp as fallback).
    if (Array.isArray(temporaryLanes) && weekKey) {
      const tempLane = temporaryLanes.find(t => t.id === lesson.bucket_id && t.weekKey === weekKey);
      if (tempLane?.teacherId) return tempLane.teacherId;
    }
  }

  // Phase 2 — day-lane fallback for legacy/orphan cards. Union permanent +
  // temp lanes via getDayLanes so a temp-lane-only day still resolves a teacher.
  if (lesson?.schoolId && lesson?.day) {
    const dayLane = getDayLanes(teacherCoverage, lesson.schoolId, lesson.day, temporaryLanes, weekKey)[0];
    if (dayLane) {
      if (Array.isArray(laneOverrides) && weekKey) {
        const override = laneOverrides.find(o => o.weekKey === weekKey && o.bucketId === dayLane.id);
        if (override?.overrideTeacherId) return override.overrideTeacherId;
      }
      return dayLane.teacherId || null;
    }
  }

  return null;
}

/**
 * Frozen-teacher stamp (moved from weeklyTimetableGenerator's stampFrozen in
 * v2.49.16 so Import from MTT stamps exactly as Generate does). Every NON-band
 * entry gets frozenTeacherId = the teacher resolved live right now —
 * getCardTeacherId(entry, teacherCoverage), no week, no overrides, no
 * temporary lanes, matching Generate. Once the week is past, the read resolver
 * prefers this stamp, so a later staffing change can't re-break it. Band
 * sessions and entries with no resolvable teacher are returned unchanged.
 */
export function stampFrozenTeacher(entries, teacherCoverage) {
  return (entries || []).map(entry => {
    if (entry.isBandSession) return entry;
    const tid = getCardTeacherId(entry, teacherCoverage);
    return tid ? { ...entry, frozenTeacherId: tid } : entry;
  });
}

/**
 * Temporary-lanes session 2 — shared day-lane enumerator.
 *
 * Returns every lane on (schoolId, day) for the given week: the
 * active permanent teacher_coverage lanes plus, when a weekKey
 * is supplied, any temporary lanes whose row matches (schoolId,
 * day, weekKey). Temporary lanes are synthesised into the same
 * camelCase shape teacher_coverage lanes use — status:"active"
 * is required because getDayLaneTeacher and the day-header chip
 * strip both filter on it — plus an informational
 * isTemporary:true flag (no styling differentiation; per the UX
 * choice temp lanes look identical to permanent lanes).
 *
 * When weekKey is null or temporaryLanes is empty, the permanent
 * set is returned unchanged, so every pre-session-2 caller
 * behaves exactly as before.
 *
 * Consolidates a (schoolId, day, active) predicate that was
 * duplicated across getDayLaneTeacher and three inline
 * WeeklyAdjustments call sites, mirroring the Spec 2 cluster 13b
 * lessonBelongsToViewedLane consolidation precedent.
 *
 * @returns {Array} permanent + temporary lane objects.
 */
export function getDayLanes(teacherCoverage, schoolId, day, temporaryLanes = [], weekKey = null) {
  const permanent = (teacherCoverage || []).filter(
    l => l.schoolId === schoolId && l.day === day && l.status === "active" && laneAppliesForWeek(l, weekKey)
  );
  if (!weekKey || !Array.isArray(temporaryLanes) || temporaryLanes.length === 0) {
    return permanent;
  }
  const temp = temporaryLanes
    .filter(t => t.schoolId === schoolId && t.day === day && t.weekKey === weekKey)
    .map(t => ({
      id: t.id,
      userId: t.userId,
      schoolId: t.schoolId,
      day: t.day,
      teacherId: t.teacherId,
      status: "active",
      notes: null,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      isTemporary: true,
    }));
  return [...permanent, ...temp];
}

/**
 * v2.49.14 — lanes the master timetable's day-header "Allocate to [teacher]"
 * menu may arm: the forward state (active, no end date), the same list Manage
 * Staff shows on the master. onAllocatePlace re-checks the armed lane against
 * this list, so a lane end-dated or archived while armed is never placed into.
 */
export function getAllocatableLanes(teacherCoverage, schoolId, day) {
  return getDayLanes(teacherCoverage, schoolId, day, [], null);
}

/**
 * Spec 2 cluster 7 — day-level lane resolution.
 * Returns the day's primary active lane row alongside the effective teacher
 * for that lane. The lane row carries the default teacher (lane.teacherId);
 * the effective teacher is override-aware when laneOverrides + weekKey are
 * provided — a (weekKey, bucketId) row's overrideTeacherId wins. When no
 * override applies, the effective teacher matches the lane teacher.
 *
 * Cluster 7 day headers consume `teacher` (override-aware on WTT, lane-only
 * on MTT). Cluster 11 card borders will read both — `lane.teacherId` for the
 * default border colour and `teacher.id` for the override-aware colour, with
 * divergence between the two surfacing the substitution at the card level.
 *
 * Multi-lane case (cluster 8a): picks the lane referenced by
 * viewedLanes[schoolId][day] when supplied AND that lane id is still in
 * the active set (defensive against deleted/archived lanes — covers
 * cluster 9's Remove Staff transition without special handling). Falls
 * back to the first-added active lane otherwise. When viewedLanes is
 * null (MTT, single-lane data, pre-cluster-8 callers), behaviour matches
 * cluster 7 — first-added active lane wins.
 *
 * Temporary-lanes session 2: a trailing `temporaryLanes` arg is
 * unioned into the enumeration via getDayLanes when weekKey is
 * supplied — temp lanes participate in the pick-one rule equally.
 *
 * @returns {{ lane, teacher } | null}  null when no active lane exists for
 *          (schoolId, day). `teacher` may be null if the resolved teacherId
 *          isn't in `teachers` (defensive).
 */
export function getDayLaneTeacher(teacherCoverage, teachers, schoolId, day, laneOverrides = null, weekKey = null, viewedLanes = null, temporaryLanes = []) {
  const dayLanes = getDayLanes(teacherCoverage, schoolId, day, temporaryLanes, weekKey);
  if (dayLanes.length === 0) return null;
  const storedLaneId = viewedLanes?.[schoolId]?.[day];
  const lane = (storedLaneId && dayLanes.some(l => l.id === storedLaneId))
    ? dayLanes.find(l => l.id === storedLaneId)
    : dayLanes[0];
  let effectiveTeacherId = lane.teacherId;
  if (Array.isArray(laneOverrides) && weekKey) {
    const override = laneOverrides.find(o => o.weekKey === weekKey && o.bucketId === lane.id);
    if (override?.overrideTeacherId) effectiveTeacherId = override.overrideTeacherId;
  }
  const teacher = (teachers || []).find(t => t.id === effectiveTeacherId) || null;
  return { lane, teacher };
}

/**
 * v2.49.14 — destination lane for the Waiting List "Place" action
 * (handleManualSchedule). The master is week-less, so it resolves the forward
 * permanent lanes with the viewed chip (unchanged). "This week" resolves for
 * the current week with that week's temporary lanes, so the selected chip —
 * a permanent teacher or a one-week teacher — is the lane the card lands on.
 * With no chip selected the day's first permanent lane wins, as before.
 */
export function getManualPlaceLane({ target, teacherCoverage, teachers, schoolId, day, laneOverrides, weekKey, viewedLanes, temporaryLanes = [] }) {
  return target === "master"
    ? getDayLaneTeacher(teacherCoverage, teachers, schoolId, day, null, null, viewedLanes)
    : getDayLaneTeacher(teacherCoverage, teachers, schoolId, day, laneOverrides, weekKey, viewedLanes, temporaryLanes);
}

/**
 * Spec 2 cluster 13b — viewed-lane membership predicate.
 * Returns true if the lesson belongs to the day's currently viewed lane (or if
 * the day is single-lane / zero-lane — both pass through to preserve the
 * pre-cluster-13 behaviour at every call site).
 *
 * Multi-lane resolution: viewedLanes[schoolId][day] selects the active lane;
 * falls back to the first-added active lane when the stored id is missing or
 * has been archived. Legacy cards without bucket_id bind to the first-added
 * lane (post-cluster-12 effectively unreachable).
 *
 * Caller passes schoolId explicitly — most sites use selectedSchool, but the
 * MTT cross-school day-header aggregation (TimetableView) passes l.schoolId
 * per-lesson because MTT spans schools when no school is selected.
 *
 * v2.49.7 — week-aware. The lane list is the same one getDayLanes builds
 * (active + laneAppliesForWeek), so the card filter, placement and the day
 * header chips agree. MTT passes weekKey null (forward state: end-dated lanes
 * are gone); WTT passes the viewed week's key. A stored viewed lane that does
 * not apply to that week falls back to the first applicable lane.
 *
 * v2.49.11 — WTT callers pass the week's temporary lanes too, so the list is
 * exactly the chip strip's (getDayLanes with temporaryLanes): a one-week
 * temporary teacher is a lane of its own, and the chips, cards, per-day Clear
 * and day-header email/export all pick the same viewed lane. Omitted (MTT,
 * weekKey null) → permanent lanes only, as before.
 */
export function lessonBelongsToViewedLane(lesson, viewedLanes, teacherCoverage, schoolId, weekKey = null, temporaryLanes = []) {
  const dayLanes = getDayLanes(teacherCoverage, schoolId, lesson.day, temporaryLanes, weekKey);
  if (dayLanes.length < 2) return true;
  const storedLaneId = viewedLanes?.[schoolId]?.[lesson.day];
  const targetLaneId = (storedLaneId && dayLanes.some(c => c.id === storedLaneId)) ? storedLaneId : dayLanes[0].id;
  if (lesson.bucket_id) return lesson.bucket_id === targetLaneId;
  return targetLaneId === dayLanes[0].id;
}

/**
 * v2.49.7 — true when a lesson's bucket_id is not one of the lanes that apply
 * to (schoolId, lesson.day) for weekKey: its lane was archived, ended before
 * that week, or belongs to another day. No chip can select such a lane, so the
 * viewed-lane filter would hide the lesson under every chip. Temporary lanes
 * for the week count as applicable. Legacy cards without bucket_id → false.
 */
export function lessonOnNonApplicableLane(lesson, teacherCoverage, schoolId, weekKey = null, temporaryLanes = []) {
  if (!lesson?.bucket_id) return false;
  return !getDayLanes(teacherCoverage, schoolId, lesson.day, temporaryLanes, weekKey).some(l => l.id === lesson.bucket_id);
}

/**
 * v2.49.7 — grid display rule. A lesson is drawn when it belongs to the viewed
 * lane, or when it sits on a lane that no longer applies (a past record must
 * not vanish because staffing changed later). Display only: per-day clear,
 * clear counts and day-header email/export keep the strict
 * lessonBelongsToViewedLane.
 */
export function lessonShownInViewedLane(lesson, viewedLanes, teacherCoverage, schoolId, weekKey = null, temporaryLanes = []) {
  return lessonBelongsToViewedLane(lesson, viewedLanes, teacherCoverage, schoolId, weekKey, temporaryLanes)
    || lessonOnNonApplicableLane(lesson, teacherCoverage, schoolId, weekKey, temporaryLanes);
}

/**
 * v2.49.15 — weekly day-header EMAIL rule (Parents / Class Teachers / Staff
 * recipient lists and the selected-chip attachment). Same as the strict
 * lessonBelongsToViewedLane, plus: on a 2+ lane day, a lesson left on a lane
 * that is not one of the day's applicable lanes (archived, ended, another
 * week's temporary lane) — which the strict filter drops under every chip —
 * goes under exactly one chip: the first chip whose teacher is the teacher
 * the card resolves to (getCardTeacherId for the week, the name the card
 * shows), else the first chip. Email only: Clear and its counts keep the
 * strict predicate, so a leftover card never becomes clearable.
 */
export function lessonInViewedLaneForEmail(lesson, viewedLanes, teacherCoverage, schoolId, weekKey = null, temporaryLanes = [], laneOverrides = null) {
  if (lessonBelongsToViewedLane(lesson, viewedLanes, teacherCoverage, schoolId, weekKey, temporaryLanes)) return true;
  if (!lessonOnNonApplicableLane(lesson, teacherCoverage, schoolId, weekKey, temporaryLanes)) return false;
  // Strict returned false, so the day has 2+ applicable lanes.
  const dayLanes = getDayLanes(teacherCoverage, schoolId, lesson.day, temporaryLanes, weekKey);
  const storedLaneId = viewedLanes?.[schoolId]?.[lesson.day];
  const targetLaneId = (storedLaneId && dayLanes.some(c => c.id === storedLaneId)) ? storedLaneId : dayLanes[0].id;
  const teacherId = getCardTeacherId(lesson, teacherCoverage, laneOverrides, weekKey, temporaryLanes);
  const ownerLane = dayLanes.find(l => teacherId && l.teacherId === teacherId) || dayLanes[0];
  return ownerLane.id === targetLaneId;
}

// ── Write helpers (cluster 9 — Add/Remove Staff UI) ─────────

/**
 * Single-row insert. Generates a fresh client-side uid() for the row id
 * and writes status='active' (RLS-scoped to auth.uid() = user_id). Throws
 * if userId is falsy. Returns a camelCase row shape matching fromRow's
 * contract so callers can splice the new lane into local teacherCoverage
 * state without re-fetching.
 *
 * Cluster 9a lands this; cluster 9b adds archiveTeacherCoverage alongside
 * the Remove Staff flow.
 *
 * Safe under the dev Proxy short-circuit: the supabase.from() call is
 * suppressed in dev, but the returned object is built from the inputs,
 * so local-state updates work in both dev and prod.
 */
export async function insertTeacherCoverage({ schoolId, day, teacherId, userId }) {
  if (!userId) throw new Error("No user ID — cannot insert teacher coverage");
  const id = uid();
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from("teacher_coverage")
    .insert({ id, user_id: userId, school_id: schoolId, day, teacher_id: teacherId, status: "active" });
  if (error) throw error;
  return { id, userId, schoolId, day, teacherId, status: "active", notes: null, createdAt: nowIso, updatedAt: nowIso };
}

/**
 * Single-row archive — flips status to 'archived' + bumps updated_at.
 * Mirrors deleteLaneOverride's surgical shape (the closer sibling — both are
 * "remove from active set" operations). Returns void; caller updates local
 * state independently. RLS scopes UPDATE by auth.uid() = user_id; no
 * client-side guard needed beyond the existing user-presence check at the
 * caller.
 *
 * Safe under the dev Proxy short-circuit: the supabase.from() call is
 * suppressed in dev; the void return means caller's local-state filter
 * fires unconditionally — correct in both dev and prod.
 *
 * Cluster 9b — Remove Staff UI.
 */
export async function archiveTeacherCoverage({ id }) {
  const { error } = await supabase
    .from("teacher_coverage")
    .update({ status: "archived", updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

/**
 * Single-row end-date — sets effective_to (+ bumps updated_at), status untouched
 * (stays 'active'). The "keep this week's lessons" branch of Remove Staff (item
 * 11): the lane stays live through the named week and stops applying to future
 * weeks / the MTT. Mirrors archiveTeacherCoverage's surgical shape.
 *
 * Safe under the dev Proxy short-circuit: the supabase.from() call is suppressed
 * in dev; the void return means the caller's local-state update fires
 * unconditionally — correct in both dev and prod.
 *
 * @param {{id: string, effectiveTo: string}} args  effectiveTo = week-Monday
 *        "YYYY-MM-DD" (toLocalDateStr(getCurrentWeekMonday())).
 */
export async function setLaneEffectiveTo({ id, effectiveTo }) {
  const { error } = await supabase
    .from("teacher_coverage")
    .update({ effective_to: effectiveTo, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}
