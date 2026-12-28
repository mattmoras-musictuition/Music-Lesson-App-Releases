// ============================================================
// Smoke tests — the write gate (utils/writeGate.js) and the assistant's
// refusal (v2.50.0). Called from runSmokeTests with its `assert` and
// `assertAsync`. FAKE clients only: these tests also run in the live app,
// where the real client's gate is open.
// ============================================================

import { gateWrites, WRITES_BLOCKED_MESSAGE } from "../utils/writeGate";
import { isFullyLoaded, assistantRefusal, LOADED, FAILED } from "../utils/loadState";

function fakeClient() {
  const calls = [];
  const query = (name) => {
    const q = { eq: () => q, select: () => q, single: () => q, then: (res, rej) => Promise.resolve({ data: name, error: null }).then(res, rej) };
    return q;
  };
  const op = (name) => (...args) => { calls.push(name); return query(name); };
  const client = {
    calls,
    from: () => ({ select: op("select"), insert: op("insert"), update: op("update"), upsert: op("upsert"), delete: op("delete") }),
    rpc: op("rpc"),
    storage: { from: () => ({ upload: op("upload"), remove: op("remove"), update: op("update"), move: op("move"), copy: op("copy"), createSignedUploadUrl: op("signed"), download: op("download") }) },
    functions: { invoke: op("invoke") },
    auth: { signUp: op("signUp"), getSession: op("getSession") },
    channel() { return this === client ? "channel" : "wrong this"; },
  };
  return client;
}

export function runWriteGateTests(assert, assertAsync) {
  const writes = {
    insert: c => c.from("t").insert({}).select().single(),
    update: c => c.from("t").update({}).eq("id", 1),
    upsert: c => c.from("t").upsert([]),
    delete: c => c.from("t").delete().eq("id", 1),
    "storage upload": c => c.storage.from("b").upload("p", "f"),
    "storage remove": c => c.storage.from("b").remove(["p"]),
    "storage update": c => c.storage.from("b").update("p", "f"),
    "storage move": c => c.storage.from("b").move("p", "q"),
    "storage copy": c => c.storage.from("b").copy("p", "q"),
    "storage createSignedUploadUrl": c => c.storage.from("b").createSignedUploadUrl("p"),
    rpc: c => c.rpc("f", {}),
    "functions.invoke": c => c.functions.invoke("f"),
    "auth.signUp (isolated client)": c => c.auth.signUp({}),
  };
  const attempt = async (write, allowed) => {
    const raw = fakeClient();
    const { data, error } = await write(gateWrites(raw, () => allowed, { includeAuth: true }));
    return { reached: raw.calls.length, data: data === null ? null : "ok", error: error && error.message, isError: error instanceof Error };
  };
  for (const [name, write] of Object.entries(writes)) {
    assertAsync(`write gate: ${name} blocked is an error and never reaches Supabase`, attempt(write, false),
      { reached: 0, data: null, error: WRITES_BLOCKED_MESSAGE, isError: true });
    assertAsync(`write gate: ${name} goes through when open`, attempt(write, true),
      { reached: 1, data: "ok", error: null, isError: false });
  }

  const reads = fakeClient();
  const closed = gateWrites(reads, () => false);
  assertAsync("write gate: reads, downloads and sign-in checks still work when blocked",
    Promise.all([closed.from("t").select("*").eq("a", 1), closed.storage.from("b").download("p"), closed.auth.getSession()]).then(rs => rs.map(r => r.data)),
    ["select", "download", "getSession"]);
  assert("write gate: other client methods keep their own this", closed.channel("x"), "channel");
  assertAsync("write gate: main client sign-up is not auth-gated by default", closed.auth.signUp({}).then(r => r.data), "signUp");

  // Opens only once fully loaded — asked at write time, on one same client.
  const keys = ["a", "b"];
  let status = null;
  const live = gateWrites(fakeClient(), () => isFullyLoaded(status, keys));
  const builder = live.from("t");
  assertAsync("write gate: opens only once fullyLoaded is true", (async () => {
    const seen = [];
    for (const next of [null, { a: LOADED }, { a: LOADED, b: FAILED }, { a: LOADED, b: LOADED }]) {
      status = next;
      seen.push(!(await builder.upsert([])).error);
    }
    return seen;
  })(), [false, false, false, true]);

  assert("assistant: refused while not fully loaded", /^Refused: .*not fully loaded.*Nothing was changed/.test(assistantRefusal(false)), true);
  assert("assistant: allowed once fully loaded", assistantRefusal(true), null);
}
