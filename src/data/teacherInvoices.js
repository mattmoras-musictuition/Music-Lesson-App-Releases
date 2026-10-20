// ============================================================
// teacherInvoices.js — pure helpers for teacher invoices delivered in-app.
// No React, no I/O: the rows come from utils/teacherInvoicesDB.js (which
// never selects pdf_base64 for lists), so smoke tests can pin these.
//
// A row is "sent" by status only. submitted_at is NOT NULL and drafts carry
// their creation time, so it can't tell a draft from a sent invoice.
// invoice_number is null on everything an older teacher build sent.
// ============================================================

const isSent = (r) => !!r && r.status === "sent";

// Unseen = sent and not yet opened (or dismissed) by the admin.
export function unseenInvoices(rows) {
  return (rows || []).filter(r => isSent(r) && !r.admin_seen_at);
}

export function unseenInvoiceIds(rows) {
  return unseenInvoices(rows).map(r => r.id);
}

// "3 – 16 Mar 2026"; a year change shows both years. Dates are YYYY-MM-DD,
// read at local noon so no timezone can shift the day.
export function invoicePeriodLabel(start, end) {
  if (!start || !end) return "";
  const a = new Date(start + "T12:00:00");
  const b = new Date(end + "T12:00:00");
  if (isNaN(a) || isNaN(b)) return "";
  const yr = { day: "numeric", month: "short", year: "numeric" };
  const left = a.getFullYear() === b.getFullYear()
    ? a.toLocaleDateString("en-AU", { day: "numeric", month: "short" })
    : a.toLocaleDateString("en-AU", yr);
  return `${left} – ${b.toLocaleDateString("en-AU", yr)}`;
}

export function invoiceTotalLabel(amount) {
  const n = Number(amount);
  if (amount == null || amount === "" || isNaN(n)) return "";
  return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function invoiceSentLabel(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d)) return "";
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

const localDateStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// The date an invoice is filed under (YYYY-MM-DD): its earliest linked hours
// entry (day_slips.slip_date, listed as row.day_slips); with no linked hours,
// period_start; with neither, the local date it was sent. "" when none.
export function invoicePlacementDate(r) {
  const slipDates = (r?.day_slips || []).map(s => s && s.slip_date).filter(Boolean).sort();
  if (slipDates.length) return String(slipDates[0]).slice(0, 10);
  if (r?.period_start) return String(r.period_start).slice(0, 10);
  const sent = r?.submitted_at ? new Date(r.submitted_at) : null;
  return sent && !isNaN(sent) ? localDateStr(sent) : "";
}

/**
 * The Invoices folder's rows: sent only, newest sent first.
 * @param {Array} rows      teacher_invoices rows (any status; drafts dropped)
 * @param {Array} teachers  admin teachers list ({ id, name })
 */
export function shapeInvoiceRows(rows, teachers) {
  const names = new Map((teachers || []).map(t => [t.id, t.name]));
  return (rows || [])
    .filter(isSent)
    .slice()
    .sort((a, b) => new Date(b.submitted_at || 0) - new Date(a.submitted_at || 0))
    .map(r => ({
      id: r.id,
      teacherId: r.teacher_id || "",
      teacherName: names.get(r.teacher_id) || "Unknown teacher",
      periodLabel: invoicePeriodLabel(r.period_start, r.period_end),
      totalLabel: invoiceTotalLabel(r.total_amount),
      sentLabel: invoiceSentLabel(r.submitted_at),
      number: r.invoice_number || "",
      isNew: !r.admin_seen_at,
      placementDate: invoicePlacementDate(r),
    }));
}
