import { parseConcertTitle, looksLikeDate, schoolLineText, buildProgramRows, nudgedProgramScale } from "./concertProgramHtml";

describe("parseConcertTitle", () => {
  test("EBPS sample splits into title and date", () => {
    expect(parseConcertTitle("EBPS Spring Concert - 24th October 2026", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "24th October 2026" });
  });

  test("en dash and em dash separators", () => {
    expect(parseConcertTitle("EBPS Spring Concert – 24th October 2026", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "24th October 2026" });
    expect(parseConcertTitle("EBPS Spring Concert — 24th October 2026", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "24th October 2026" });
  });

  test("extra spaces around the separator are tolerated; date kept as typed", () => {
    expect(parseConcertTitle("  EBPS   Spring Concert   -   24 Oct 2026  ", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "24 Oct 2026" });
    expect(parseConcertTitle("EBPS Spring Concert - 24/10/2026", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "24/10/2026" });
  });

  test("title with no date keeps the whole (acronym-stripped) title", () => {
    expect(parseConcertTitle("EBPS Spring Concert", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "" });
  });

  test("a hyphen that isn't a date is left in the title", () => {
    expect(parseConcertTitle("Rock-a-thon - Term 4", "EBPS"))
      .toEqual({ title: "Rock-a-thon - Term 4", date: "" });
  });

  test("title without the acronym", () => {
    expect(parseConcertTitle("Spring Concert - 24th October 2026", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "24th October 2026" });
  });

  test("lowercase acronym is stripped", () => {
    expect(parseConcertTitle("ebps Spring Concert - 24th October 2026", "EBPS"))
      .toEqual({ title: "Spring Concert", date: "24th October 2026" });
  });

  test("acronym only as part of a word is not stripped", () => {
    expect(parseConcertTitle("EBPSX Concert", "EBPS")).toEqual({ title: "EBPSX Concert", date: "" });
  });

  test("a title that strips to nothing falls back to the original", () => {
    expect(parseConcertTitle("EBPS - 24th October 2026", "EBPS"))
      .toEqual({ title: "EBPS - 24th October 2026", date: "" });
  });

  test("no acronym given", () => {
    expect(parseConcertTitle("EBPS Spring Concert - 24th October 2026", ""))
      .toEqual({ title: "EBPS Spring Concert", date: "24th October 2026" });
  });
});

describe("looksLikeDate", () => {
  test.each([
    "24th October 2026", "24 Oct 2026", "24/10/2026", "1st Sept 2026",
    "October 24th, 2026", "Saturday 24th October 2026", "24th October", "24.10.26",
  ])("accepts %s", s => expect(looksLikeDate(s)).toBe(true));

  test.each([
    "Term 4", "Encore", "32nd October 2026", "24/13/2026", "2026", "Spring",
  ])("rejects %s", s => expect(looksLikeDate(s)).toBe(false));
});

describe("schoolLineText", () => {
  test("drops a trailing School, any case", () => {
    expect(schoolLineText("East Bentleigh Primary School")).toBe("East Bentleigh Primary");
    expect(schoolLineText("  Murrumbeena Primary school  ")).toBe("Murrumbeena Primary");
    expect(schoolLineText("Schoolhouse Academy")).toBe("Schoolhouse Academy");
  });
});

describe("buildProgramRows", () => {
  test("full instrument names, brackets kept, blank instrument suppressed", () => {
    const rows = buildProgramRows([
      { title: "Piece", performers: [
        { name: "Mia Gerger", instrument: "Piano" },
        { name: "Meg Van Haven", instrument: "Vocals" },
        { name: "Sam Lee", instrument: "" },
      ] },
    ], new Map());
    expect(rows[0].performers).toBe("Mia Gerger (Piano), Meg Van Haven (Vocals), Sam Lee");
  });
});

describe("nudgedProgramScale", () => {
  test("steps down 5% of auto-fit and clamps at the 70% floor", () => {
    expect(nudgedProgramScale(1, 0)).toBe(1);
    expect(nudgedProgramScale(1, 2)).toBeCloseTo(0.9);
    expect(nudgedProgramScale(0.8, 3)).toBeCloseTo(0.7);
    expect(nudgedProgramScale(0.75, 4)).toBe(0.7);
  });
});
