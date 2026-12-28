// ============================================================
// Smoke tests — per-collection load state (utils/loadState.js, v2.50.0).
// Called from runSmokeTests with its `assert` and `assertAsync`.
// ============================================================

import { loadCollections, isFullyLoaded, LOADED, FAILED } from "../utils/loadState";
import { REQUIRED_COLLECTIONS } from "../utils/startupLoad";
import { NotLoadedBanner } from "../components/NotLoadedBanner";

export function runLoadStateTests(assert, assertAsync) {
  const run = async (load, opts = {}, spec = {}) => {
    const saved = [], logged = [];
    const { values, status } = await loadCollections(
      [{ key: "a", label: "things", load, fallback: () => ["cached"], save: v => { saved.push(v); }, ...spec }],
      { logError: (m, d) => logged.push(m + ": " + d), ...opts });
    return { value: values.a, status: status.a, saved, logged };
  };
  const fail = async () => { throw new Error("Failed to fetch"); };

  assertAsync("load state: rows count as loaded and refresh the cache", run(async () => ["x"]),
    { value: ["x"], status: LOADED, saved: [["x"]], logged: [] });
  assertAsync("load state: empty counts as loaded, no cache fallback, cache kept", run(async () => []),
    { value: [], status: LOADED, saved: [], logged: [] });
  assertAsync("load state: empty map and null count as loaded",
    Promise.all([run(async () => ({})), run(async () => null)]).then(rs => rs.map(r => [r.value, r.status])), [[{}, LOADED], [null, LOADED]]);
  assertAsync("load state: cacheEmpty overwrites the cache with an empty answer", run(async () => [], {}, { cacheEmpty: true }).then(r => r.saved), [[]]);
  assertAsync("load state: an error shows the cache but marks the collection failed", run(fail),
    { value: ["cached"], status: FAILED, saved: [], logged: ["Failed to load things from Supabase: Failed to fetch"] });
  let asked = 0;
  assertAsync("load state: signed out asks nothing and fails everything",
    run(async () => { asked++; return []; }, { blockedReason: "not signed in" }).then(r => ({ value: r.value, status: r.status, asked })),
    { value: ["cached"], status: FAILED, asked: 0 });
  assertAsync("load state: one failure does not stop the rest", loadCollections([
    { key: "a", label: "a", load: fail, fallback: () => [] },
    { key: "b", label: "b", load: async () => [1], fallback: () => [] },
  ]).then(r => r.status), { a: FAILED, b: LOADED });

  assert("fully loaded: all loaded", isFullyLoaded({ a: LOADED, b: LOADED }, ["a", "b"]), true);
  assert("fully loaded: one failed", isFullyLoaded({ a: LOADED, b: FAILED }, ["a", "b"]), false);
  assert("fully loaded: one never reported", isFullyLoaded({ a: LOADED }, ["a", "b"]), false);
  assert("fully loaded: nothing reported yet", isFullyLoaded(null, ["a"]), false);
  const all = Object.fromEntries(REQUIRED_COLLECTIONS.map(k => [k, LOADED]));
  assert("fully loaded: every start-up collection is required", REQUIRED_COLLECTIONS.length, 22);
  assert("fully loaded: teacherActuals is required", isFullyLoaded({ ...all, teacherActuals: FAILED }, REQUIRED_COLLECTIONS), false);
  assert("fully loaded: the real list, all loaded", isFullyLoaded(all, REQUIRED_COLLECTIONS), true);

  assert("banner: hidden once fully loaded", NotLoadedBanner({ fullyLoaded: true }), null);
  assert("banner: exact text while not fully loaded", NotLoadedBanner({ fullyLoaded: false }).props.children,
    "Not fully loaded — the app couldn't reach the database when it started. Nothing you change will be saved. Quit and reopen once you're online.");
}
