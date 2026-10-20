// ============================================================
// invoiceFolders.js — what the Documents > Invoices pane lists, and the
// Invoices > "Term N YYYY" > fortnight folders in the sidebar. Pure: no
// React, no I/O. Rows come from utils/teacherInvoicesDB.js and are shaped by
// shapeInvoiceRows, so smoke tests can feed real-shaped rows through the
// exact functions the page and pane call.
//
// Display-only grouping, computed on every render — nothing is stored.
//   - Each invoice is filed by ONE date (invoicePlacementDate): its earliest
//     linked hours entry, else period_start, else the day it was sent. Hours
//     spanning two fortnights or two terms go by that earliest date.
//   - Terms come from getTerms (term_break interruptions). Week numbers count
//     Mondays from the Monday of the term's first day, the same rule as the
//     Weekly page (computeTermWeekNum); a smoke test checks they agree.
//   - Fortnights are term weeks 1–2, 3–4, …; a final odd week has its own
//     folder. Hours dated inside a term break go in that break's "Holidays"
//     folder, under the term that just finished.
// ============================================================

import { shapeInvoiceRows } from "./teacherInvoices";
import { getTerms, getCurrentTerm, getMondayOf } from "../utils/termWeeks";

// Fixed short months: en-AU's toLocaleDateString writes "Sept".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const HOLIDAYS_ORDER = 1000;

const parseDay = (s) => new Date(s + "T00:00:00");
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// "5–18 Oct", "28 Sep–11 Oct", "19 Dec–26 Jan", "4 Oct".
export function daySpanLabel(a, b) {
  const left = `${a.getDate()} ${MONTHS[a.getMonth()]}`;
  if (!b || ymd(a) === ymd(b)) return left;
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  return `${sameMonth ? a.getDate() : left}–${b.getDate()} ${MONTHS[b.getMonth()]}`;
}

const sortedBreaks = (termBreaks) =>
  (termBreaks || []).filter(tb => tb && tb.date).slice().sort((a, b) => a.date.localeCompare(b.date));

const termsFor = (breaks, now) => getTerms(breaks, now).slice().sort((a, b) => a.start - b.start);

/** Term week number of a date (week 1 = the week holding the term's first day). */
export function termWeekOf(term, date) {
  const d = typeof date === "string" ? parseDay(date) : date;
  return Math.max(1, Math.round((getMondayOf(d) - getMondayOf(term.start)) / WEEK_MS) + 1);
}

const termInfo = (term) => ({ termKey: term.key, termLabel: `Term ${term.num} ${term.year}`, termStart: ymd(term.start) });

function fortnightFolder(term, week) {
  const lastWeek = termWeekOf(term, term.end);
  const first = week % 2 === 1 ? week : week - 1;
  const second = first + 1 <= lastWeek ? first + 1 : null;
  const monday = addDays(getMondayOf(term.start), (first - 1) * 7);
  const start = monday < term.start ? term.start : monday;
  const sunday = addDays(monday, second ? 13 : 6);
  const end = sunday > term.end ? term.end : sunday;
  return {
    ...termInfo(term), key: `${term.key}|W${first}`, order: first,
    label: `${second ? `Weeks ${first}–${second}` : `Week ${first}`} · ${daySpanLabel(start, end)}`,
  };
}

function holidaysFolder(term, brk) {
  const span = brk
    ? daySpanLabel(parseDay(brk.date), parseDay(brk.endDate || brk.date))
    : `from ${daySpanLabel(addDays(term.end, 1))}`;
  return { ...termInfo(term), key: `${term.key}|H`, order: HOLIDAYS_ORDER, label: `Holidays · ${span}` };
}

/**
 * The folder one date files under, or null with no usable date.
 * @param {string} dateStr  YYYY-MM-DD
 * @param {Array} terms     getTerms output, sorted by start
 * @param {Array} breaks    term_break interruptions, sorted by date
 */
export function folderForDate(dateStr, terms, breaks) {
  if (!dateStr) return null;
  const d = parseDay(dateStr);
  if (isNaN(d)) return null;
  const brk = breaks.find(tb => dateStr >= tb.date && dateStr <= (tb.endDate || tb.date));
  if (brk) {
    const before = terms.filter(t => t.end < parseDay(brk.date)).pop();
    if (before) return holidaysFolder(before, brk);
  }
  const term = terms.find(t => d >= getMondayOf(t.start) && d < addDays(getMondayOf(t.end), 7));
  if (term) return fortnightFolder(term, termWeekOf(term, d));
  // Between a break's end and the next term's first day (or a break that was
  // never entered): week 1 of the next term, as the Weekly page numbers it.
  const next = terms.find(t => t.start > d);
  if (next) return fortnightFolder(next, 1);
  const prev = terms.filter(t => t.end < d).pop();
  return prev ? holidaysFolder(prev, null) : null;
}

/**
 * The sidebar tree: terms newest first, each with its fortnight folders in
 * week order and Holidays last. Only folders holding invoices appear.
 * ids keep the shaped rows' order (newest sent first).
 * @param {Array} shaped      shapeInvoiceRows output
 * @param {Array} termBreaks  term_break interruptions ({ date, endDate })
 * @param {Date}  [now]
 * @returns {{ terms: Array<{key,label,start,count,ids,folders:Array<{key,label,order,count,ids}>}>, unplaced: string[] }}
 */
export function groupInvoiceFolders(shaped, termBreaks, now = new Date()) {
  const breaks = sortedBreaks(termBreaks);
  const terms = termsFor(breaks, now);
  const byTerm = new Map();
  const unplaced = [];
  for (const r of shaped || []) {
    const f = folderForDate(r.placementDate, terms, breaks);
    if (!f) { unplaced.push(r.id); continue; }
    if (!byTerm.has(f.termKey)) byTerm.set(f.termKey, { key: f.termKey, label: f.termLabel, start: f.termStart, count: 0, ids: [], folders: new Map() });
    const t = byTerm.get(f.termKey);
    if (!t.folders.has(f.key)) t.folders.set(f.key, { key: f.key, label: f.label, order: f.order, count: 0, ids: [] });
    const folder = t.folders.get(f.key);
    t.count++; t.ids.push(r.id);
    folder.count++; folder.ids.push(r.id);
  }
  return {
    terms: [...byTerm.values()]
      .sort((a, b) => b.start.localeCompare(a.start))
      .map(t => ({ ...t, folders: [...t.folders.values()].sort((a, b) => a.order - b.order) })),
    unplaced,
  };
}

export const invoiceFolderTree = (rows, teachers, termBreaks, now) =>
  groupInvoiceFolders(shapeInvoiceRows(rows, teachers), termBreaks, now);

// Sidebar selection values: null = all invoices, "T:<termKey>", "F:<folderKey>".
export const termSelection = (termKey) => "T:" + termKey;
export const folderSelection = (folderKey) => "F:" + folderKey;

/** The term or folder a selection names, with its pane title; null for all / gone. */
export function findInvoiceFolder(tree, selection) {
  if (!selection || !tree) return null;
  for (const t of tree.terms) {
    if (selection === termSelection(t.key)) return { ids: t.ids, title: t.label };
    const f = t.folders.find(x => selection === folderSelection(x.key));
    if (f) return { ids: f.ids, title: `${t.label} · ${f.label}` };
  }
  return null;
}

/**
 * Terms open when the sidebar first shows the tree: the current term (during
 * holidays, the term just finished, which holds the Holidays folder) and,
 * when arriving from the Dashboard chip, every term holding a new invoice.
 */
export function defaultOpenTerms(tree, termBreaks, now = new Date(), newIds = null) {
  const current = getCurrentTerm(termsFor(sortedBreaks(termBreaks), now), now);
  const open = (tree?.terms || [])
    .filter(t => (current && t.key === current.key) || (newIds && t.ids.some(id => newIds.includes(id))))
    .map(t => t.key);
  return open;
}

/**
 * The pane's list: sent invoices, newest sent first, limited to the selected
 * term or fortnight folder (all when none), plus how many of those are new.
 * @param {Array} rows      teacher_invoices rows (null before the first load)
 * @param {Array} teachers  admin teachers list ({ id, name })
 * @param {Object} [opts]   { termBreaks, now, selection }
 */
export function invoicePaneModel(rows, teachers, { termBreaks, now, selection } = {}) {
  const shaped = shapeInvoiceRows(rows, teachers);
  const folder = selection ? findInvoiceFolder(groupInvoiceFolders(shaped, termBreaks, now), selection) : null;
  const list = folder ? shaped.filter(r => folder.ids.includes(r.id)) : shaped;
  return { rows: list, newCount: list.filter(r => r.isNew).length, title: folder ? folder.title : "" };
}
