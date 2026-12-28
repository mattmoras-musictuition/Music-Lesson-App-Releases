// ============================================================
// masterBreaksDB.js
// Supabase load/sync for the masterBreaks collection.
// Migration added: session 21
// ============================================================

import { supabase } from "../supabaseClient";
import { fetchAllRows, deleteMissingRows } from "./supabasePaging";

// ---- LOAD ----
// Reads all master_break rows for the current user from Supabase.
// Returns an array of camelCase break objects. Throws on error — null used to
// be returned, which callers could not tell apart from an empty table.
// `client` is injectable for the smoke tests.
export async function loadMasterBreaksFromSupabase(client = supabase) {
  const { data, error } = await fetchAllRows(() => client
    .from("master_breaks")
    .select("*")
    .order("school_id")
    .order("day")
    .order("time"));

  if (error) throw new Error(error.message);

  return (data || []).map((row) => ({
    id:       row.id,
    schoolId: row.school_id,
    day:      row.day,
    time:     row.time,
  }));
}

// ---- SYNC ----
// Upserts all current master break entries for this user, then deletes
// any rows in Supabase that are no longer in the local array.
export async function syncMasterBreaksToSupabase(masterBreaks, userId) {
  if (!userId) return;

  // Upsert all current entries
  if (masterBreaks.length > 0) {
    const rows = masterBreaks.map((b) => ({
      id:        b.id,
      user_id:   userId,
      school_id: b.schoolId || "",
      day:       b.day      || "",
      time:      b.time     || "",
    }));

    const { error: upsertError } = await supabase
      .from("master_breaks")
      .upsert(rows, { onConflict: "id" });

    if (upsertError) {
      console.error("syncMasterBreaksToSupabase upsert error:", upsertError);
      return;
    }
  }

  // Delete rows that no longer exist locally
  const { error: deleteError } = await deleteMissingRows(supabase, "master_breaks", userId, masterBreaks.map((b) => b.id));
  if (deleteError) console.error("syncMasterBreaksToSupabase delete error:", deleteError);
}
