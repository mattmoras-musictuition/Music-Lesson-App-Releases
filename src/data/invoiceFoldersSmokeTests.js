// ============================================================
// INVOICE FOLDERS SMOKE TESTS — the Documents > Invoices pane's list, fed
// real-shaped teacher_invoices rows through invoicePaneModel (the function
// the pane calls).
// ============================================================

import { invoicePaneModel, invoiceFolderTree, groupInvoiceFolders, folderForDate, termWeekOf, defaultOpenTerms, termSelection, folderSelection } from "./invoiceFolders";
import { shapeInvoiceRows, invoicePlacementDate } from "./teacherInvoices";
import { getTerms } from "../utils/termWeeks";
import { computeTermWeekNum } from "../utils/tallyHelpers";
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
  // v2.49.28 adds placementDate to each row; every other field is unchanged.
  assert("invoice pane: flat list identical to before", m.rows.map(({ placementDate, ...rest }) => rest), FLAT_BEFORE);
  assert("invoice pane: new count", m.newCount, 3);
  assert("invoice pane: not loaded / empty", [invoicePaneModel(null, TEACHERS), invoicePaneModel([], null)],
    [{ rows: [], newCount: 0, title: "" }, { rows: [], newCount: 0, title: "" }]);
}

// ── Term > fortnight folders (v2.49.28) ──

// Live term breaks (owner query, 20 Oct 2026), as interruptions rows.
export const LIVE_TERM_BREAKS = [
  { id: "tb1", type: "term_break", date: "2026-04-03", endDate: "2026-04-19" },
  { id: "tb2", type: "term_break", date: "2026-06-27", endDate: "2026-07-12" },
  { id: "tb3", type: "term_break", date: "2026-09-19", endDate: "2026-10-04" },
  { id: "tb4", type: "term_break", date: "2026-12-19", endDate: "2027-01-26" },
];
const NOW = new Date("2026-10-20T10:00:00");
const LIVE_TEACHERS = [{ id: "t_p", name: "Philip Thomas" }, { id: "t_m", name: "Matt Moras" }, { id: "t_r", name: "Rauzah Hamzah" }];

// The 25 live sent invoices (owner query, 20 Oct 2026), in sent order: real
// teachers, invoice numbers, sent dates, period starts and earliest linked
// hours (null = no linked slips). Ids, times of day, amounts and seen
// stamps are synthetic; a row's linked hours are its earliest date only.
export function liveShapedInvoiceRows() {
  const inv = (n, teacher, number, sent, ps, earliest) => ({
    id: "inv" + String(n).padStart(2, "0"), teacher_id: teacher, period_start: ps, period_end: null, status: "sent",
    hourly_rate: 50, total_hours: 10, total_amount: 500, submitted_at: `${sent}T02:${String(n).padStart(2, "0")}:00Z`,
    invoice_number: number, admin_seen_at: n >= 24 ? null : `${sent}T09:00:00Z`,
    day_slips: earliest ? [{ slip_date: earliest }] : [],
  });
  return [
    inv(1, "t_p", null, "2026-05-03", "2026-04-26", null),
    inv(2, "t_m", null, "2026-05-17", "2026-05-10", null),
    inv(3, "t_p", null, "2026-05-18", "2026-05-10", null),
    inv(4, "t_r", null, "2026-05-20", "2026-05-10", null),
    inv(5, "t_p", null, "2026-05-29", "2026-05-24", null),
    inv(6, "t_r", null, "2026-06-01", "2026-05-24", null),
    inv(7, "t_r", null, "2026-06-13", "2026-06-07", null),
    inv(8, "t_p", null, "2026-06-14", "2026-06-07", null),
    inv(9, "t_m", null, "2026-06-19", "2026-06-07", null),
    inv(10, "t_r", null, "2026-06-19", "2026-06-07", null),
    inv(11, "t_p", null, "2026-06-26", "2026-06-21", null),
    inv(12, "t_r", null, "2026-06-27", "2026-06-21", "2026-06-22"),
    inv(13, "t_r", null, "2026-07-17", "2026-07-05", "2026-07-13"),
    inv(14, "t_r", null, "2026-07-24", "2026-07-19", "2026-07-20"),
    inv(15, "t_p", null, "2026-07-30", "2026-07-19", "2026-07-13"),
    inv(16, "t_r", null, "2026-08-07", "2026-08-02", "2026-07-28"),
    inv(17, "t_p", null, "2026-08-18", "2026-08-16", "2026-08-10"),
    inv(18, "t_r", null, "2026-08-23", "2026-08-16", "2026-08-10"),
    inv(19, "t_p", null, "2026-09-01", "2026-08-30", "2026-08-24"),
    inv(20, "t_r", null, "2026-09-04", "2026-08-30", "2026-08-24"),
    inv(21, "t_p", null, "2026-09-16", "2026-09-13", "2026-09-06"),
    inv(22, "t_r", null, "2026-09-18", "2026-09-13", "2026-09-07"),
    inv(23, "t_r", "INV-0012", "2026-10-15", "2026-10-11", "2026-10-05"),
    inv(24, "t_r", "INV-0013", "2026-10-15", "2026-10-11", "2026-10-12"),
    inv(25, "t_p", "INV-0010", "2026-10-15", "2026-10-11", "2026-10-05"),
  ];
}

const sortedLiveBreaks = () => LIVE_TERM_BREAKS.slice().sort((a, b) => a.date.localeCompare(b.date));
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const placedLabel = (dateStr, breaks = sortedLiveBreaks(), now = NOW) => {
  const terms = getTerms(breaks, now).slice().sort((a, b) => a.start - b.start);
  const f = folderForDate(dateStr, terms, breaks);
  return f ? `${f.termLabel} · ${f.label}` : null;
};
const treeSummary = (tree) => tree.terms.map(t => [t.label, t.count, t.folders.map(f => [f.label, f.count])]);

// Every Monday of 2026 Terms 1–4: the folders' week number = the Weekly
// page's (computeTermWeekNum, the same rule as its inline getTermWeekNum),
// and the fortnight folder starts on the right odd week.
export function runInvoiceWeekRuleTests(assert) {
  const breaks = sortedLiveBreaks();
  const terms = getTerms(breaks, NOW).filter(t => t.year === 2026).sort((a, b) => a.start - b.start);
  assert("invoice folders: 2026 has four terms", terms.map(t => `${t.label} ${ymdOf(t.start)}–${ymdOf(t.end)}`),
    ["2026 Term 1 2026-01-27–2026-04-02", "2026 Term 2 2026-04-20–2026-06-26", "2026 Term 3 2026-07-13–2026-09-18", "2026 Term 4 2026-10-05–2026-12-18"]);
  const mismatches = [];
  let checked = 0;
  for (const t of terms) {
    const d = new Date(t.start); d.setDate(d.getDate() + (d.getDay() === 0 ? -6 : 1 - d.getDay()));
    for (; d <= t.end; d.setDate(d.getDate() + 7)) {
      const key = ymdOf(d);
      const ours = termWeekOf(t, key);
      const weekly = computeTermWeekNum(key, breaks);
      const f = folderForDate(key, getTerms(breaks, NOW).sort((a, b) => a.start - b.start), breaks);
      const wantKey = `${t.key}|W${ours % 2 === 1 ? ours : ours - 1}`;
      checked++;
      if (ours !== weekly || !f || f.key !== wantKey) mismatches.push([key, ours, weekly, f && f.key]);
    }
  }
  assert("invoice folders: week rule agrees with Weekly for every Monday of 2026 Terms 1-4", mismatches, []);
  assert("invoice folders: Mondays checked (10+10+10+11)", checked, 41);
}

export function runInvoiceFolderTests(assert) {
  const rows = liveShapedInvoiceRows();
  const shaped = shapeInvoiceRows(rows, LIVE_TEACHERS);
  const tree = groupInvoiceFolders(shaped, LIVE_TERM_BREAKS, NOW);

  // The 25 live rows: where each one lands (owner's expected folders).
  const where = {};
  for (const t of tree.terms) for (const f of t.folders) for (const id of f.ids) where[id] = `${t.label} · ${f.label}`;
  const T2 = "Term 2 2026 · ", T3 = "Term 3 2026 · ", T4 = "Term 4 2026 · ";
  const W = { t2w1: T2 + "Weeks 1–2 · 20 Apr–3 May", t2w3: T2 + "Weeks 3–4 · 4–17 May", t2w5: T2 + "Weeks 5–6 · 18–31 May", t2w7: T2 + "Weeks 7–8 · 1–14 Jun", t2w9: T2 + "Weeks 9–10 · 15–26 Jun",
    t3w1: T3 + "Weeks 1–2 · 13–26 Jul", t3w3: T3 + "Weeks 3–4 · 27 Jul–9 Aug", t3w5: T3 + "Weeks 5–6 · 10–23 Aug", t3w7: T3 + "Weeks 7–8 · 24 Aug–6 Sep", t3w9: T3 + "Weeks 9–10 · 7–18 Sep",
    t4w1: T4 + "Weeks 1–2 · 5–18 Oct" };
  assert("invoice folders: each live invoice's folder", rows.map(r => [r.id, where[r.id]]), [
    ["inv01", W.t2w1], ["inv02", W.t2w3], ["inv03", W.t2w3], ["inv04", W.t2w3], ["inv05", W.t2w5],
    ["inv06", W.t2w5], ["inv07", W.t2w7], ["inv08", W.t2w7], ["inv09", W.t2w7], ["inv10", W.t2w7],
    ["inv11", W.t2w9], ["inv12", W.t2w9], ["inv13", W.t3w1], ["inv14", W.t3w1], ["inv15", W.t3w1],
    ["inv16", W.t3w3], ["inv17", W.t3w5], ["inv18", W.t3w5], ["inv19", W.t3w7], ["inv20", W.t3w7],
    // 6 Sep is the Sunday of T3 week 8; 7 Sep is the Monday of week 9.
    ["inv21", W.t3w7], ["inv22", W.t3w9],
    ["inv23", W.t4w1], ["inv24", W.t4w1], ["inv25", W.t4w1],
  ]);
  // Sort order + counts: newest term first, weeks in order. No Holidays folder.
  assert("invoice folders: live tree", treeSummary(tree), [
    ["Term 4 2026", 3, [["Weeks 1–2 · 5–18 Oct", 3]]],
    ["Term 3 2026", 10, [["Weeks 1–2 · 13–26 Jul", 3], ["Weeks 3–4 · 27 Jul–9 Aug", 1], ["Weeks 5–6 · 10–23 Aug", 2], ["Weeks 7–8 · 24 Aug–6 Sep", 3], ["Weeks 9–10 · 7–18 Sep", 1]]],
    ["Term 2 2026", 12, [["Weeks 1–2 · 20 Apr–3 May", 1], ["Weeks 3–4 · 4–17 May", 3], ["Weeks 5–6 · 18–31 May", 2], ["Weeks 7–8 · 1–14 Jun", 4], ["Weeks 9–10 · 15–26 Jun", 2]]],
  ]);
  assert("invoice folders: counts add up, nothing unplaced", [tree.terms.reduce((n, t) => n + t.count, 0), tree.unplaced], [25, []]);
  assert("invoice folders: invoices newest sent first inside a folder", tree.terms[1].folders[0].ids, ["inv15", "inv14", "inv13"]);
  assert("invoice folders: page tree = same grouping", invoiceFolderTree(rows, LIVE_TEACHERS, LIVE_TERM_BREAKS, NOW), tree);

  // Placement date: earliest linked hours; else period_start; else sent date.
  assert("invoice folders: placement = earliest linked hours", invoicePlacementDate({ day_slips: [{ slip_date: "2026-06-22" }, { slip_date: "2026-06-15" }], period_start: "2026-06-01" }), "2026-06-15");
  assert("invoice folders: no linked hours -> period_start", [invoicePlacementDate({ day_slips: [], period_start: "2026-05-04" }), invoicePlacementDate({ period_start: "2026-05-04" })], ["2026-05-04", "2026-05-04"]);
  assert("invoice folders: no hours, no period -> sent date", invoicePlacementDate({ period_start: null, submitted_at: "2026-10-18T02:00:00Z" }), "2026-10-18");
  assert("invoice folders: nothing at all -> blank", invoicePlacementDate({}), "");

  // Hours spanning two fortnights / two terms go by the earliest date.
  const span = (slips) => placedLabel(invoicePlacementDate({ day_slips: slips.map(d => ({ slip_date: d })) }));
  assert("invoice folders: hours across two fortnights", span(["2026-10-20", "2026-10-16"]), "Term 4 2026 · Weeks 1–2 · 5–18 Oct");
  assert("invoice folders: hours across two terms", span(["2026-10-06", "2026-09-17"]), "Term 3 2026 · Weeks 9–10 · 7–18 Sep");
  assert("invoice folders: holiday-only hours", span(["2026-09-30", "2026-09-23"]), "Term 3 2026 · Holidays · 19 Sep–4 Oct");
  assert("invoice folders: summer holiday hours (into next year)", placedLabel("2027-01-05"), "Term 4 2026 · Holidays · 19 Dec–26 Jan");

  // 11-week Term 4: Week 11 alone; exact label text.
  assert("invoice folders: 11-week term labels", ["2026-10-05", "2026-11-30", "2026-12-14", "2026-12-18"].map(d => placedLabel(d)), [
    "Term 4 2026 · Weeks 1–2 · 5–18 Oct", "Term 4 2026 · Weeks 9–10 · 30 Nov–13 Dec", "Term 4 2026 · Week 11 · 14–18 Dec", "Term 4 2026 · Week 11 · 14–18 Dec"]);
  assert("invoice folders: term starting mid-week clips week 1", placedLabel("2026-01-26"), "Term 1 2026 · Weeks 1–2 · 27 Jan–8 Feb");
  assert("invoice folders: gap before a late Term 1 -> its week 1", placedLabel("2027-01-28"), "Term 1 2027 · Weeks 1–2 · 2–14 Feb");

  // A 9-week term (made-up 2030 breaks): Week 9 alone.
  const b30 = [{ date: "2030-03-30", endDate: "2030-04-14" }];
  const now30 = new Date("2030-03-01T10:00:00");
  assert("invoice folders: 9-week term labels", ["2030-01-29", "2030-03-11", "2030-03-25", "2030-04-02"].map(d => placedLabel(d, b30, now30)), [
    "Term 1 2030 · Weeks 1–2 · 29 Jan–10 Feb", "Term 1 2030 · Weeks 7–8 · 11–24 Mar", "Term 1 2030 · Week 9 · 25–29 Mar", "Term 1 2030 · Holidays · 30 Mar–14 Apr"]);

  // Sidebar default: the current term open; in holidays, the term just
  // finished; from the Dashboard chip, also every term holding a new invoice.
  assert("invoice folders: current term open by default", defaultOpenTerms(tree, LIVE_TERM_BREAKS, NOW), ["2026-T4"]);
  assert("invoice folders: in the Sep holidays Term 3 opens", defaultOpenTerms(tree, LIVE_TERM_BREAKS, new Date("2026-09-25T10:00:00")), ["2026-T3"]);
  assert("invoice folders: chip also opens terms with new invoices", defaultOpenTerms(tree, LIVE_TERM_BREAKS, NOW, ["inv22", "inv25"]), ["2026-T4", "2026-T3"]);
  assert("invoice folders: no tree yet -> nothing open", defaultOpenTerms(null, LIVE_TERM_BREAKS, NOW), []);

  // The pane lists only the selected folder.
  const pane = (selection) => { const m = invoicePaneModel(rows, LIVE_TEACHERS, { termBreaks: LIVE_TERM_BREAKS, now: NOW, selection }); return [m.rows.map(r => r.id), m.newCount, m.title]; };
  assert("invoice folders: pane shows one fortnight", pane(folderSelection("2026-T3|W1")), [["inv15", "inv14", "inv13"], 0, "Term 3 2026 · Weeks 1–2 · 13–26 Jul"]);
  assert("invoice folders: pane shows one term", pane(termSelection("2026-T4")), [["inv25", "inv24", "inv23"], 2, "Term 4 2026"]);
  const withHoliday = [...rows, { ...rows[24], id: "hol1", day_slips: [{ slip_date: "2026-09-23" }], admin_seen_at: null }];
  const hol = invoicePaneModel(withHoliday, LIVE_TEACHERS, { termBreaks: LIVE_TERM_BREAKS, now: NOW, selection: folderSelection("2026-T3|H") });
  assert("invoice folders: pane Holidays folder", [hol.rows.map(r => r.id), hol.newCount, hol.title], [["hol1"], 1, "Term 3 2026 · Holidays · 19 Sep–4 Oct"]);
  assert("invoice folders: live rows have no Holidays folder", pane(folderSelection("2026-T3|H"))[0].length, 25);
  const all = pane(null), gone = pane(folderSelection("2025-T9|W1"));
  assert("invoice folders: Invoices itself / a vanished folder show all", [all[0].length, all[1], all[2], gone[0].length, gone[2]], [25, 2, "", 25, ""]);
}
