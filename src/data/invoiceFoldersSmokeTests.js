// ============================================================
// INVOICE FOLDERS SMOKE TESTS — the Documents > Invoices pane's list, fed
// real-shaped teacher_invoices rows through invoicePaneModel (the function
// the pane calls).
// ============================================================

import { invoicePaneModel } from "./invoiceFolders";
import { invoiceRows } from "./teacherInvoicesSmokeTests";

const TEACHERS = [{ id: "t_r", name: "Rauzah" }, { id: "t_b", name: "Ben" }];

// The flat list exactly as the pane rendered it before invoiceFolders.js
// (shapeInvoiceRows on teacherInvoicesSmokeTests' rows, captured at 662385f).
const FLAT_BEFORE = [
  { id: "new1", teacherId: "t_b", teacherName: "Ben", periodLabel: "2 Mar – 15 Mar 2099", totalLabel: "$1,234.50", sentLabel: "18 Mar 2099", number: "INV-0007", isNew: true },
  { id: "seen1", teacherId: "t_r", teacherName: "Rauzah", periodLabel: "2 Mar – 15 Mar 2099", totalLabel: "$500.00", sentLabel: "17 Mar 2099", number: "", isNew: false },
  { id: "old1", teacherId: "t_r", teacherName: "Rauzah", periodLabel: "2 Mar – 15 Mar 2099", totalLabel: "$500.00", sentLabel: "16 Mar 2099", number: "", isNew: true },
  { id: "ghost1", teacherId: "t_gone", teacherName: "Unknown teacher", periodLabel: "22 Dec 2098 – 4 Jan 2099", totalLabel: "$500.00", sentLabel: "5 Jan 2099", number: "", isNew: true },
];

export function runInvoicePaneFlatTests(assert) {
  const m = invoicePaneModel(invoiceRows(), TEACHERS);
  assert("invoice pane: flat list identical to before", m.rows, FLAT_BEFORE);
  assert("invoice pane: new count", m.newCount, 3);
  assert("invoice pane: not loaded / empty", [invoicePaneModel(null, TEACHERS), invoicePaneModel([], null)],
    [{ rows: [], newCount: 0 }, { rows: [], newCount: 0 }]);
}
