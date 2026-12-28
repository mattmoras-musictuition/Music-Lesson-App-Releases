// ============================================================
// startupLoad.js — everything the app reads from Supabase when it starts
// (v2.50.0; moved out of App.js so it can be called again).
//
// loadStartupData() returns plain values plus a per-collection status; App.js
// decides what to do with them. teacherActuals loads beside its own realtime
// subscription in App.js and reports its status there, so it is required
// (REQUIRED_COLLECTIONS) but not in this list.
// ============================================================

import { STORAGE_KEYS } from "../constants";
import { migrateData, loadData, saveData, loadSchools, loadStudents, loadSpecialists } from "./backup";
import { loadCollections } from "./loadState";
import { loadSchoolsFromSupabase } from "./schoolsDB";
import { loadStudentsFromSupabase } from "./studentsDB";
import { loadEnrolmentsFromSupabase } from "./enrolmentsDB";
import { loadTeachersFromSupabase } from "./teachersDB";
import { loadTeacherCoverageFromSupabase, loadArchivedLanesFromSupabase } from "./teacherCoverageDB";
import { loadLaneOverridesFromSupabase } from "./laneOverridesDB";
import { loadTemporaryLanesFromSupabase } from "./temporaryLanesDB";
import { loadCatchupsFromSupabase } from "./catchupsDB";
import { loadSpecialistsFromSupabase } from "./specialistsDB";
import { loadInterruptionsFromSupabase } from "./interruptionsDB";
import { loadGroupsFromSupabase } from "./groupsDB";
import { loadBandsFromSupabase } from "./bandsDB";
import { loadResourcesFromSupabase } from "./resourcesDB";
import { loadDocumentsFromSupabase } from "./documentsDB";
import { loadTimetableFromSupabase } from "./timetableDB";
import { loadWeeklyAdjustmentsFromSupabase } from "./weeklyAdjustmentsDB";
import { loadTallyEntriesFromSupabase } from "./tallyEntriesDB";
import { loadMasterBreaksFromSupabase } from "./masterBreaksDB";
import { loadContactsFromSupabase } from "./contactsDB";
import { loadInstColorsFromSupabase } from "./helpers";

// Cache-backed: shown from localStorage when Supabase fails.
const cached = (key, label, load, empty = [], readCache = () => loadData(STORAGE_KEYS[key], empty)) =>
  ({ key, label, load, fallback: readCache, save: (v) => saveData(STORAGE_KEYS[key], v) });
// Supabase only: no local copy, so a failure shows nothing.
const remoteOnly = (key, label, load) => ({ key, label, load, fallback: () => [] });

function startupSpecs(userId) {
  return [
    cached("schools", "schools", loadSchoolsFromSupabase, [], async () => migrateData("schools", await loadSchools())),
    cached("students", "students", loadStudentsFromSupabase, [], async () => migrateData("students", await loadStudents())),
    cached("enrolments", "enrolments", loadEnrolmentsFromSupabase),
    cached("teachers", "teachers", loadTeachersFromSupabase, [], async () => migrateData("teachers", await loadData(STORAGE_KEYS.teachers, []))),
    cached("teacherCoverage", "teacher_coverage", loadTeacherCoverageFromSupabase),
    // Archived lanes → lane-history index (v2.49.8). Empty = day-lane fallback.
    remoteOnly("laneHistory", "archived lanes", loadArchivedLanesFromSupabase),
    remoteOnly("laneOverrides", "lane_overrides", loadLaneOverridesFromSupabase),
    remoteOnly("temporaryLanes", "temporary_lanes", loadTemporaryLanesFromSupabase),
    remoteOnly("catchups", "catchups", loadCatchupsFromSupabase),
    cached("specialists", "specialists", () => loadSpecialistsFromSupabase(), [], loadSpecialists),
    cached("interruptions", "interruptions", loadInterruptionsFromSupabase),
    cached("groups", "groups", loadGroupsFromSupabase, [], async () => migrateData("groups", await loadData(STORAGE_KEYS.groups, []))),
    cached("bands", "bands", loadBandsFromSupabase),
    // An empty shared pool is a valid state, so it overwrites the cache too.
    { ...cached("resources", "resources", loadResourcesFromSupabase), cacheEmpty: true },
    cached("documents", "documents", loadDocumentsFromSupabase),
    cached("timetable", "timetable", loadTimetableFromSupabase, null),
    cached("weeklyTimetables", "weekly timetables", loadWeeklyAdjustmentsFromSupabase, {}),
    cached("tallyEntries", "tally entries", () => loadTallyEntriesFromSupabase(userId), [], async () => migrateData("tallyEntries", await loadData(STORAGE_KEYS.tallyEntries, []))),
    cached("masterBreaks", "master breaks", () => loadMasterBreaksFromSupabase()),
    cached("contacts", "contacts", loadContactsFromSupabase),
    // Applied inside helpers.js, which also keeps its own local copy.
    { key: "instrumentColors", label: "instrument colours", load: loadInstColorsFromSupabase, fallback: () => null },
  ];
}

export const REQUIRED_COLLECTIONS = [...startupSpecs(null).map(s => s.key), "teacherActuals"];

export function loadStartupData({ userId, logError }) {
  return loadCollections(startupSpecs(userId), {
    logError,
    blockedReason: userId ? null : "not signed in when the app started",
  });
}
