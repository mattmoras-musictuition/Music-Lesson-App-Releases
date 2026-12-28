// ============================================================
// loadState.js — did everything really load? (v2.50.0). Pure.
//
// A collection is "loaded" only when Supabase answered without an error. An
// empty answer is a real answer and counts as loaded. On an error the cached
// copy is still shown, but the collection is marked "failed", and the app is
// then not fully loaded: nothing may be saved for the rest of the session.
// ============================================================

export const LOADED = "loaded";
export const FAILED = "failed";

const hasContent = (v) =>
  v !== null && v !== undefined && (Array.isArray(v) ? v.length > 0 : typeof v !== "object" || Object.keys(v).length > 0);

// specs: [{ key, label, load, fallback, save?, cacheEmpty? }]
//   load      — () => Promise, throws on error
//   fallback  — () => cached value (or an empty one) to display after an error
//   save      — (value) => refresh the local cache after a good load. Skipped
//               for an empty answer unless cacheEmpty, so a surprise empty
//               table never wipes the last good local copy.
// blockedReason: when set (e.g. not signed in), nothing is asked of Supabase
//   — a signed-out read answers "empty" without an error — and every
//   collection is marked failed.
// Safe to call again: it holds no state and touches none of the caller's.
export async function loadCollections(specs, { logError = () => {}, blockedReason = null } = {}) {
  const values = {};
  const status = {};
  if (blockedReason) logError("Nothing loaded from Supabase", blockedReason);
  for (const { key, label, load, fallback, save, cacheEmpty } of specs) {
    try {
      if (blockedReason) throw new Error(blockedReason);
      values[key] = await load();
      status[key] = LOADED;
      if (save && (cacheEmpty || hasContent(values[key]))) await save(values[key]);
    } catch (err) {
      if (!blockedReason) logError(`Failed to load ${label} from Supabase`, err?.message);
      status[key] = FAILED;
      values[key] = await fallback();
    }
  }
  return { values, status };
}

// True only when every required key is present and loaded.
export function isFullyLoaded(status, requiredKeys) {
  return requiredKeys.length > 0 && requiredKeys.every(k => status?.[k] === LOADED);
}

// What the assistant's tools answer instead of running. null = go ahead.
export function assistantRefusal(fullyLoaded) {
  if (fullyLoaded) return null;
  return "Refused: the app is not fully loaded — it couldn't reach the database when it started, so what it shows may be out of date and nothing can be saved. Nothing was changed. Do not retry; tell the user to quit and reopen the app once they are online.";
}
