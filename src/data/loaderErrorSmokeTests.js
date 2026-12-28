// ============================================================
// Smoke tests — loaders throw on a database error (v2.50.0) instead of
// returning null / {}. Called from runSmokeTests with its `assertAsync`.
// Uses fake clients only; nothing here reaches Supabase.
// ============================================================

import { loadMasterBreaksFromSupabase } from "../utils/masterBreaksDB";
import { loadSpecialistsFromSupabase } from "../utils/specialistsDB";
import { loadTallyEntriesFromSupabase } from "../utils/tallyEntriesDB";
import { loadTeacherActualsFromSupabase } from "../utils/teacherActualsDB";

// Any query chain, awaiting to `result`.
export function fakeClient(result) {
  const builder = new Proxy({}, {
    get: (_t, prop) => prop === "then"
      ? (resolve, reject) => Promise.resolve(result).then(resolve, reject)
      : () => builder,
  });
  return { from: () => builder };
}

export function runLoaderErrorTests(assertAsync) {
  const failing = () => fakeClient({ data: null, error: { message: "Failed to fetch" } });
  const empty = () => fakeClient({ data: [], error: null });
  const outcome = (p) => p.then(v => ({ value: v }), e => ({ threw: e.message }));
  const cases = [
    ["masterBreaks", c => loadMasterBreaksFromSupabase(c), []],
    ["specialists", c => loadSpecialistsFromSupabase(c), []],
    ["tallyEntries", c => loadTallyEntriesFromSupabase("u1", c), []],
    ["teacherActuals", c => loadTeacherActualsFromSupabase(c), {}],
  ];
  for (const [name, load, emptyValue] of cases) {
    assertAsync(`loader error: ${name} throws`, outcome(load(failing())), { threw: "Failed to fetch" });
    assertAsync(`loader error: ${name} empty table is not an error`, outcome(load(empty())), { value: emptyValue });
  }
}
