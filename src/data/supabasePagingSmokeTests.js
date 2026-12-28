// ============================================================
// Smoke tests — paging past the 1000-row cap and batched diff deletes
// (utils/supabasePaging.js, v2.50.0). Called from runSmokeTests with its
// `assertAsync`. In-memory fake database; nothing here reaches Supabase.
// ============================================================

import { fetchAllRows, deleteMissingRows } from "../utils/supabasePaging";
import { loadTallyEntriesFromSupabase } from "../utils/tallyEntriesDB";

// Behaves like PostgREST where it matters: caps every read at 1000 rows,
// applies orderings in sequence, and shuffles rows whose sort values tie (a
// different way on every request), as an unstable sort may.
function fakeDb(tables, { failReadAt = null, failDeletes = false } = {}) {
  const log = { reads: 0, deletes: [] };
  const client = {
    from(table) {
      const orders = [], filters = [];
      let mode = "select", range = null;
      const run = () => {
        const matches = r => filters.every(f => f(r));
        if (mode === "delete") {
          if (failDeletes) return { data: null, error: { message: "delete failed" } };
          const gone = tables[table].filter(matches).map(r => r.id);
          log.deletes.push(gone);
          tables[table] = tables[table].filter(r => !gone.includes(r.id));
          return { data: null, error: null };
        }
        log.reads++;
        if (failReadAt === log.reads) return { data: null, error: { message: "Failed to fetch" } };
        const list = tables[table].filter(matches);
        const turn = list.length ? (log.reads * 7) % list.length : 0;
        const rows = [...list.slice(turn), ...list.slice(0, turn)].sort((a, b) => {
          for (const [c, asc] of orders) if (a[c] !== b[c]) return (a[c] < b[c] ? -1 : 1) * (asc ? 1 : -1);
          return 0;
        });
        const [from, to] = range || [0, Infinity];
        return { data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null };
      };
      const q = {
        select: () => q,
        delete: () => { mode = "delete"; return q; },
        eq: (c, v) => { filters.push(r => r[c] === v); return q; },
        in: (c, vs) => { filters.push(r => vs.includes(r[c])); return q; },
        order: (c, o) => { orders.push([c, !o || o.ascending !== false]); return q; },
        range: (a, b) => { range = [a, b]; return q; },
        then: (res, rej) => Promise.resolve(run()).then(res, rej),
      };
      return q;
    },
  };
  return { client, log, tables };
}

const pad = n => String(n).padStart(5, "0");
const makeRows = (n) => Array.from({ length: n }, (_, i) => ({ id: "r" + pad(i), user_id: "u1", week_key: "w" + (i % 3), day: "Monday", student_name: "Same" }));

export function runSupabasePagingTests(assertAsync) {
  const failing = fakeDb({ t: makeRows(2500) }, { failReadAt: 2 });
  const page = async (n, orderWeek) => {
    const db = fakeDb({ t: makeRows(n) });
    const { data, error } = await fetchAllRows(() => {
      const q = db.client.from("t").select("*");
      return orderWeek ? q.order("week_key", { ascending: false }) : q;
    });
    const sorted = data.every((r, i) => i === 0 || !orderWeek || data[i - 1].week_key >= r.week_key);
    return { count: data.length, unique: new Set(data.map(r => r.id)).size, reads: db.log.reads, sorted, error };
  };
  assertAsync("paging: 2500 rows, no duplicates or gaps", page(2500), { count: 2500, unique: 2500, reads: 3, sorted: true, error: null });
  assertAsync("paging: tied sort values stay complete and keep the display order", page(2500, true), { count: 2500, unique: 2500, reads: 3, sorted: true, error: null });
  assertAsync("paging: exactly 1000 rows", page(1000), { count: 1000, unique: 1000, reads: 2, sorted: true, error: null });
  assertAsync("paging: under one page is one request", page(999), { count: 999, unique: 999, reads: 1, sorted: true, error: null });
  assertAsync("paging: empty table", page(0), { count: 0, unique: 0, reads: 1, sorted: true, error: null });
  assertAsync("paging: an error on a later page is an error, not a short list", fetchAllRows(() => failing.client.from("t").select("*")), { data: null, error: { message: "Failed to fetch" } });
  assertAsync("paging: a loader returns more than 1000 rows",
    loadTallyEntriesFromSupabase("u1", fakeDb({ tally_entries: makeRows(1500) }).client).then(r => new Set(r.map(e => e.id)).size), 1500);

  const sweep = async (remote, local, opts) => {
    const db = fakeDb({ t: remote }, opts);
    const { error } = await deleteMissingRows(db.client, "t", "u1", local);
    return { left: db.tables.t.map(r => r.id), batches: db.log.deletes.map(b => b.length), error };
  };
  const rows1500 = makeRows(1500);
  const keepIds = rows1500.filter((_, i) => i >= 450).map(r => r.id);
  assertAsync("diff delete: only missing ids, in batches of at most 200", sweep(rows1500, keepIds), { left: keepIds, batches: [200, 200, 50], error: null });
  assertAsync("diff delete: a missing row past the first 1000 is still found",
    sweep(rows1500, rows1500.slice(0, 1499).map(r => r.id)).then(r => ({ n: r.left.length, batches: r.batches })), { n: 1499, batches: [1] });
  assertAsync("diff delete: empty remote deletes nothing", sweep([], ["a", "b"]), { left: [], batches: [], error: null });
  assertAsync("diff delete: nothing missing sends no delete", sweep(makeRows(3), makeRows(3).map(r => r.id)).then(r => r.batches), []);
  assertAsync("diff delete: another user's rows are never touched",
    sweep([{ id: "x", user_id: "u2" }, { id: "y", user_id: "u1" }], []), { left: ["x"], batches: [1], error: null });
  assertAsync("diff delete: a failed id read deletes nothing",
    sweep(makeRows(3), [], { failReadAt: 1 }).then(r => ({ n: r.left.length, batches: r.batches, error: r.error })), { n: 3, batches: [], error: { message: "Failed to fetch" } });
  assertAsync("diff delete: a delete error is reported",
    sweep(makeRows(3), [], { failDeletes: true }).then(r => r.error), { message: "delete failed" });
}
