// ============================================================
// invoiceFolders.js — what the Documents > Invoices pane lists. Pure: no
// React, no I/O. Rows come from utils/teacherInvoicesDB.js and are shaped by
// shapeInvoiceRows, so smoke tests can feed real-shaped rows through the
// exact function the pane calls.
// ============================================================

import { shapeInvoiceRows } from "./teacherInvoices";

/**
 * The pane's list: sent invoices, newest sent first, plus how many are new.
 * @param {Array} rows      teacher_invoices rows (null before the first load)
 * @param {Array} teachers  admin teachers list ({ id, name })
 */
export function invoicePaneModel(rows, teachers) {
  const shaped = shapeInvoiceRows(rows, teachers);
  return { rows: shaped, newCount: shaped.filter(r => r.isNew).length };
}
