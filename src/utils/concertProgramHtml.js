// ============================================================
// concertProgramHtml.js — the printed audience program (§4.7).
//
// Builds a self-contained A4 PORTRAIT HTML document, rendered to PDF
// via electronPrintToPdf. Structured like tallyPdfHtml.js (inline CSS,
// no React, no imports from the app's stylesheet) and deliberately
// independent of exportHelpers.js, whose builders are timetable-shaped
// and whose shared CSS is landscape-biased.
//
// WHAT THIS IS: a formal programme handed to parents at a school
// concert. It is not a running sheet and not a backstage document. That
// is why there are no item numbers, no teachers, no notes, no
// attachments and no band names — the numbering exists in the app for
// ordering only, and everything else is production detail an audience
// does not want.
//
// ── DESIGN (locked with Matt from mockups) ──────────────────
// A4 page with a double ruled frame; Cormorant Garamond throughout,
// everything centred. Header: school line (small caps-style), concert
// title, italic date, a line of music notes; then each piece as a
// title over an italic performer line; a single ♫ to close.
//
// ── ORIENTATION ─────────────────────────────────────────────
// preload.js:28 accepts only (html) and drops any options argument, so
// orientation CANNOT be passed through the Electron bridge. Portrait is
// therefore set by this document's own `@page` rule. Nothing here may
// depend on passing print options.
//
// ── FITTING ─────────────────────────────────────────────────
// The program always fits one page. The fit is MEASURED, not
// estimated: an inline script in the document lays the page out in the
// real renderer (the hidden Electron window that prints it), finds the
// largest scale ≤ 1 at which the content fits inside the inner frame,
// and applies it as one CSS variable that every size and gap is
// multiplied by. That runs at load, before printToPDF fires (the main
// process waits for did-finish-load plus a settle delay). The export
// dialog runs the same document in a hidden iframe to learn the
// auto-fit scale for its label — see measureProgramAutoFit().
// ============================================================

import { preferredDisplayName } from "./studentName";
import { getSchoolAcronym } from "./helpers";
import { CORMORANT_FONT_FACE_CSS } from "./concertProgramFonts";

// ── Scale ───────────────────────────────────────────────────
// 1.0 is the locked design. Auto-fit never enlarges past it, and never
// shrinks below the floor: a program that still overflows at 70% keeps
// 70% and is allowed to overflow (with a console warning) rather than
// becoming unreadable.
export const MIN_PROGRAM_SCALE  = 0.70;
export const PROGRAM_NUDGE_STEP = 0.05;

// The manual nudge only ever goes DOWN from auto-fit, in 5% steps of the
// auto-fit scale, clamped at the floor. It can never exceed auto-fit, so
// it can never push the program onto a second page.
export function nudgedProgramScale(autoFit, steps) {
  const a = Number.isFinite(autoFit) ? autoFit : 1;
  const n = Math.max(0, Math.floor(Number(steps) || 0));
  return Math.max(MIN_PROGRAM_SCALE, a * (1 - PROGRAM_NUDGE_STEP * n));
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// studentsById is a Map in ConcertsManager, but accept a plain object
// too so the builder isn't coupled to one caller's data structure.
function lookupStudent(studentsById, id) {
  if (!studentsById || !id) return null;
  if (typeof studentsById.get === "function") return studentsById.get(id) || null;
  return studentsById[id] || null;
}

// ── Heading model ───────────────────────────────────────────
//
// concerts.title is ONE free-text box, retyped each year, and there is no
// date column — Matt types e.g. "EBPS Spring Concert - 24th October 2026".
// The programme wants those as separate lines, so the title is read for
// that pattern. Anything that doesn't match prints as typed: text is never
// dropped, reformatted or invented.

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const WEEKDAY_RE = /^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\.?,?\s+/i;

function monthIndex(word) {
  const w = String(word || "").toLowerCase().replace(/\.$/, "");
  if (w.length < 3) return -1;
  // "Sept" is the one common abbreviation that isn't the first 3 letters.
  if (w === "sept") return 8;
  return MONTHS.findIndex(m => m === w || (w.length === 3 && m.startsWith(w)));
}

const validDay = d => d >= 1 && d <= 31;

// True when the whole string reads as a calendar date. Accepts an optional
// leading weekday, ordinal suffixes, day-first or month-first names, and
// numeric d/m/y with "/", "-" or "." separators. Year optional for the
// worded forms ("24th October").
export function looksLikeDate(text) {
  let s = String(text || "").trim();
  if (!s) return false;
  s = s.replace(WEEKDAY_RE, "");
  s = s.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1").replace(/,/g, " ").replace(/\s+/g, " ").trim();

  let m = s.match(/^(\d{1,2})\s+([A-Za-z]+\.?)(?:\s+(\d{2}|\d{4}))?$/);       // 24 October 2026
  if (m) return validDay(+m[1]) && monthIndex(m[2]) >= 0;

  m = s.match(/^([A-Za-z]+\.?)\s+(\d{1,2})(?:\s+(\d{2}|\d{4}))?$/);           // October 24 2026
  if (m) return validDay(+m[2]) && monthIndex(m[1]) >= 0;

  m = s.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|\d{4})$/);                   // 24/10/2026
  if (m) return validDay(+m[1]) && +m[3] >= 1 && +m[3] <= 12;

  return false;
}

// "East Bentleigh Primary School" → "East Bentleigh Primary". Uppercased
// by CSS at print time, so the stored casing is left alone here.
export function schoolLineText(schoolName) {
  return String(schoolName || "").trim().replace(/\s*\bschool\s*$/i, "").trim();
}

/**
 * Split the stored concert title into the programme's heading lines.
 *
 * 1. Strip a leading school acronym (followed by whitespace), any case.
 * 2. If what's left ends in " - ", " – " or " — " plus a date, split there.
 *    The date is kept EXACTLY as typed (trimmed).
 * 3. An empty result falls back to the full original title.
 *
 * @param {string} title   — concerts.title, verbatim
 * @param {string} acronym — getSchoolAcronym(school), may be ""
 * @returns {{ title: string, date: string }}
 */
export function parseConcertTitle(title, acronym) {
  const original = String(title || "").trim();
  let rest = original;

  // The date comes off first, so "EBPS - 24th October 2026" is seen as an
  // acronym-only title (→ fallback) rather than leaving a stray dash.
  let date = "";
  // Greedy head: the LAST separator wins, so a dash inside the title stays.
  const m = rest.match(/^(.*\S)\s+[-–—]\s+(\S.*)$/);
  if (m && looksLikeDate(m[2])) {
    rest = m[1].trim();
    date = m[2].trim();
  }

  const ac = String(acronym || "").trim();
  if (ac) {
    const escaped = ac.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    rest = rest.replace(new RegExp(`^${escaped}(\\s+|$)`, "i"), "").trim();
  }

  if (!rest) return { title: original, date: "" };
  return { title: rest, date };
}

// ── Content model ───────────────────────────────────────────

// Full name for one performer (§4.7 prints full names, not first names).
// A linked student resolves through studentsById; a free-text performer
// uses their typed name verbatim. A studentId that no longer resolves —
// the student left the school and was deleted — falls back to any name
// stored on the row, and if there is none the performer is dropped
// entirely by buildProgramRows rather than printing a blank or an id.
//
// A resolved student name goes through preferredDisplayName, so
// "Megumi (Meg) Van Haven" prints as "Meg Van Haven" — the name the child
// is actually called in front of an audience. The same helper runs on the
// list rows in ConcertsManager, so screen and paper always agree.
//
// A free-text performer is NOT transformed: that field is labelled "Name as
// it should print", so what was typed is what was meant.
function performerName(p, studentsById) {
  const stored = (p?.name || "").trim();
  if (p?.studentId) {
    const full = (lookupStudent(studentsById, p.studentId)?.name || "").trim();
    if (full) return (preferredDisplayName(full) || full).trim();
    return stored;
  }
  return stored;
}

// "Mia Gerger (Piano)" — the stored instrument name in full, never the
// abbreviation (a formal programme spells everything out). A blank
// instrument suppresses the parenthetical, so "Name ()" can never print.
function performerText(p, studentsById) {
  const name = performerName(p, studentsById);
  if (!name) return "";
  const inst = (p?.instrument || "").trim();
  return inst ? `${name} (${inst})` : name;
}

// One row per piece, in the order given. Performers are comma-separated
// on one wrapping run and deliberately NOT grouped by instrument. A
// piece with no resolvable performers keeps its title and prints alone.
export function buildProgramRows(items, studentsById) {
  return (items || []).map(it => ({
    title: (it?.title || "").trim(),
    performers: (it?.performers || [])
      .map(p => performerText(p, studentsById))
      .filter(Boolean)
      .join(", "),
  }));
}

// ── In-page fit script ──────────────────────────────────────
//
// Runs inside the rendered document. Steps the scale down from 1.0 in 1%
// increments until the content fits the inner frame's content box, floor
// MIN_PROGRAM_SCALE; then applies the nudge (which only ever goes lower).
// The result is published on window.__programFit for the dialog's
// measurement iframe and for the runtime checks.
//
// Fonts are awaited first: measuring before Cormorant has loaded would
// fit the fallback face, whose metrics differ.
function fitScript(nudgeSteps) {
  return `
(function () {
  var MIN = ${MIN_PROGRAM_SCALE}, STEP = ${PROGRAM_NUDGE_STEP}, NUDGE = ${Math.max(0, Math.floor(nudgeSteps || 0))};
  function fit() {
    var root = document.documentElement;
    var frame = document.querySelector(".frame-inner");
    var content = document.querySelector(".content");
    var cs = getComputedStyle(frame);
    var room = frame.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    function fitsAt(s) {
      root.style.setProperty("--s", String(s));
      return content.getBoundingClientRect().height <= room + 0.5;
    }
    var auto = MIN, overflow = true;
    for (var i = 100; i >= Math.round(MIN * 100); i--) {
      if (fitsAt(i / 100)) { auto = i / 100; overflow = false; break; }
    }
    if (overflow) console.warn("[concert program] content overflows the page even at the " + Math.round(MIN * 100) + "% floor");
    var scale = Math.max(MIN, auto * (1 - STEP * NUDGE));
    root.style.setProperty("--s", String(scale));
    window.__programFit = { autoFit: auto, scale: scale, nudgeSteps: NUDGE, overflow: overflow };
  }
  var ready = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
  ready.then(fit, fit);
})();`;
}

// ── HTML ────────────────────────────────────────────────────

/**
 * Build the complete printable program document.
 *
 * @param {Object}     params
 * @param {string}     params.title        — concerts.title, verbatim
 * @param {Object}     params.school       — the concert's school record (by concerts.school_id)
 * @param {Array}      params.items        — concert_items in position order
 * @param {Map|Object} params.studentsById — for resolving linked performers to full names
 * @param {number}     [params.nudgeSteps=0] — 5% steps below auto-fit; 0 = Auto
 * @returns {string} a complete HTML document
 */
export function buildConcertProgramHtml({ title, school, items, studentsById, nudgeSteps = 0 }) {
  const rows    = buildProgramRows(items, studentsById);
  const heading = parseConcertTitle(title, school ? getSchoolAcronym(school) : "");
  const schoolLine = schoolLineText(school?.name);

  const piecesHtml = rows.map(r => `
      <div class="piece">
        <div class="piece-title">${esc(r.title || "Untitled")}</div>
        ${r.performers ? `<div class="performers">${esc(r.performers)}</div>` : ""}
      </div>`).join("");

  // Every size and gap is the locked design's px value (measured at a
  // 794px-wide page, i.e. A4 at 96dpi) times --s. Letter-spaced lines get
  // a matching left pad so the trailing spacing doesn't pull them off
  // centre.
  const px = n => `calc(${n}px * var(--s))`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(heading.title || "Concert Program")}</title>
<style>
${CORMORANT_FONT_FACE_CSS}
  /* Portrait is set HERE, not via bridge options — preload.js drops them. */
  @page { size: A4 portrait; margin: 0; }
  :root { --s: 1; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #FFFFFF; }
  body {
    font-family: 'Cormorant Garamond', Georgia, serif;
    color: #1a1a1a;
    text-align: center;
    -webkit-print-color-adjust: exact;
  }
  /* The sheet IS the page. A hair under 297mm so sub-pixel rounding can
     never spill a blank second page. Overflow stays visible: a program
     too long even at the floor runs on rather than losing text. */
  .sheet { width: 210mm; height: 296.5mm; padding: 10mm; }
  .frame-outer { height: 100%; border: 2px solid #2b2b2b; padding: 1.5mm; }
  .frame-inner { height: 100%; border: 1px solid #2b2b2b; padding: 10mm 13mm 8mm; }
  .school {
    font-size: ${px(15)}; font-weight: 400; color: #555;
    text-transform: uppercase;
    letter-spacing: ${px(5)}; padding-left: ${px(5)};
    line-height: 1.3;
  }
  .title { font-size: ${px(38)}; font-weight: 500; line-height: 1.15; margin-top: ${px(10)}; }
  .date  { font-size: ${px(19)}; font-style: italic; color: #555; line-height: 1.3; margin-top: ${px(6)}; }
  .notes {
    font-size: ${px(20)}; color: #555; line-height: 1.3;
    letter-spacing: ${px(12)}; padding-left: ${px(12)};
    margin-top: ${px(10)};
  }
  .pieces { margin-top: ${px(30)}; }
  .piece + .piece { margin-top: ${px(13)}; }
  .piece-title { font-size: ${px(22)}; font-weight: 500; line-height: 1.2; }
  .performers {
    font-size: ${px(17)}; font-style: italic; color: #444; line-height: 1.35;
    word-wrap: break-word;
  }
  .closing { font-size: ${px(20)}; color: #555; line-height: 1.3; margin-top: ${px(20)}; }
</style>
</head>
<body>
  <div class="sheet"><div class="frame-outer"><div class="frame-inner"><div class="content">
    ${schoolLine ? `<div class="school">${esc(schoolLine)}</div>` : ""}
    ${heading.title ? `<div class="title">${esc(heading.title)}</div>` : ""}
    ${heading.date ? `<div class="date">${esc(heading.date)}</div>` : ""}
    <div class="notes">♪ ♫ ♪</div>
    <div class="pieces">${piecesHtml}
    </div>
    <div class="closing">♫</div>
  </div></div></div></div>
<script>${fitScript(nudgeSteps)}</script>
</body>
</html>`;
}

// ── Measuring auto-fit from the app ─────────────────────────
//
// The dialog needs the auto-fit scale to label the nudge ("85%") and to
// know when minus reaches the floor. It loads the same document into a
// hidden, page-sized iframe and reads what the in-page script measured —
// same engine, same bundled font, so the same answer the print window
// will reach. Resolves null if the measurement doesn't arrive.
export function measureProgramAutoFit(html, timeoutMs = 5000) {
  return new Promise(resolve => {
    if (typeof document === "undefined") { resolve(null); return; }
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    Object.assign(frame.style, {
      position: "fixed", left: "-10000px", top: "0",
      width: "210mm", height: "297mm", border: "0", visibility: "hidden",
    });
    const started = Date.now();
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      frame.remove();
      resolve(v);
    };
    const poll = () => {
      if (done) return;
      const fit = frame.contentWindow && frame.contentWindow.__programFit;
      if (fit) { finish(fit.autoFit); return; }
      if (Date.now() - started > timeoutMs) { finish(null); return; }
      setTimeout(poll, 50);
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
    poll();
  });
}
