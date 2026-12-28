// ============================================================
// supabasePaging.js — read every row, delete safely (v2.50.0)
//
// PostgREST returns at most 1000 rows per request and says nothing when it
// cuts a list short. Two helpers, no state:
//
//   fetchAllRows     — reads a list in pages of 1000 until a short page.
//   deleteMissingRows — the "remove what is no longer in the app" half of the
//                      whole-collection syncs: reads every remote id, diffs
//                      against the local ids, deletes only the missing ones.
//
// Both resolve to { data, error } like supabase-js; they never throw for a
// database error, so callers keep their existing error handling.
// ============================================================

export const PAGE_SIZE = 1000;
export const DELETE_BATCH_SIZE = 200;

// makeQuery: () => a FRESH query (from + select + filters + display order).
// A builder can only be awaited once, so it is called per page.
// tieBreakers: columns that together identify a row. They are appended after
// the query's own ordering, which keeps that ordering and makes it stable —
// without one, rows with equal sort values can repeat or vanish between pages.
export async function fetchAllRows(makeQuery, { tieBreakers = ["id"], pageSize = PAGE_SIZE } = {}) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    let query = makeQuery();
    for (const column of tieBreakers) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) return { data: null, error };
    const page = data || [];
    for (const row of page) rows.push(row);
    if (page.length < pageSize) return { data: rows, error: null };
  }
}

// Deletes this user's rows in `table` whose id is not in localIds. Stops at
// the first error. data = the ids deleted.
export async function deleteMissingRows(client, table, userId, localIds) {
  const { data: remoteRows, error } = await fetchAllRows(() => client
    .from(table)
    .select("id")
    .eq("user_id", userId));
  if (error) return { data: null, error };

  const keep = new Set(localIds);
  const missing = remoteRows.map(r => r.id).filter(id => !keep.has(id));
  for (let i = 0; i < missing.length; i += DELETE_BATCH_SIZE) {
    const { error: deleteError } = await client
      .from(table)
      .delete()
      .in("id", missing.slice(i, i + DELETE_BATCH_SIZE));
    if (deleteError) return { data: null, error: deleteError };
  }
  return { data: missing, error: null };
}
