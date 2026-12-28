// ============================================================
// writeGate.js — refuses every Supabase write while the app is not fully
// loaded (v2.50.0). Pure; supabaseClient.js wires it to the real clients.
//
// A refused write resolves to { data: null, error } — an ERROR, never a fake
// success — so each caller's own failure path runs. Reads, auth sessions and
// realtime pass straight through.
// ============================================================

export const WRITES_BLOCKED_MESSAGE = "Writes blocked: app not fully loaded";

const TABLE_WRITES = new Set(["insert", "update", "upsert", "delete"]);
const STORAGE_WRITES = new Set(["upload", "uploadToSignedUrl", "update", "remove", "move", "copy", "createSignedUploadUrl"]);
const FUNCTION_CALLS = new Set(["invoke"]);
const AUTH_WRITES = new Set(["signUp", "updateUser"]);

const blockedResult = () => ({ data: null, error: new Error(WRITES_BLOCKED_MESSAGE) });

// Accepts any further chaining (.eq().select().single()…) and awaits to the
// blocked result.
function blockedQuery() {
  const settled = Promise.resolve(blockedResult());
  const proxy = new Proxy({}, {
    get(_target, prop) {
      if (typeof prop === "symbol") return undefined;
      if (prop === "then" || prop === "catch" || prop === "finally") return settled[prop].bind(settled);
      return () => proxy;
    },
  });
  return proxy;
}

// `target` with some members replaced; everything else behaves as before.
function override(target, replace) {
  return new Proxy(target, {
    get(t, prop) {
      const replacement = replace(prop);
      if (replacement !== undefined) return replacement;
      const value = Reflect.get(t, prop, t);
      return typeof value === "function" ? value.bind(t) : value;
    },
  });
}

// isAllowed is asked at the moment of each write, not when the client or a
// query builder is created.
export function gateWrites(client, isAllowed, { includeAuth = false } = {}) {
  const guard = (target, writes, blocked) => override(target, prop => {
    if (typeof prop !== "string" || !writes.has(prop)) return undefined;
    return (...args) => (isAllowed() ? target[prop](...args) : blocked());
  });
  const blockedPromise = () => Promise.resolve(blockedResult());

  return override(client, prop => {
    switch (prop) {
      case "from": return table => guard(client.from(table), TABLE_WRITES, blockedQuery);
      case "rpc": return (...args) => (isAllowed() ? client.rpc(...args) : blockedQuery());
      case "storage": return override(client.storage, p =>
        (p === "from" ? bucket => guard(client.storage.from(bucket), STORAGE_WRITES, blockedPromise) : undefined));
      case "functions": return guard(client.functions, FUNCTION_CALLS, blockedPromise);
      case "auth": return includeAuth ? guard(client.auth, AUTH_WRITES, blockedPromise) : undefined;
      default: return undefined;
    }
  });
}
