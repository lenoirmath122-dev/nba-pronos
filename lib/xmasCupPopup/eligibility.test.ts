import { describe, expect, it } from "vitest";
import { XMAS_CUP_POPUP_FALLBACK_END, resolveXmasCupPopup, xmasCupPopupEnd } from "./eligibility";

const nowMs = Date.parse("2026-12-15T12:00:00Z");
const base = {
  competitionType: "DAILY_MATCH" as const,
  hasXmasSeries: true,
  xmasMatchTimes: ["2026-12-25T17:00:00Z", "2026-12-26T02:00:00Z", null],
  authenticated: false,
  nowMs,
};

describe("xmasCupPopupEnd", () => {
  it("prend le dernier coup d'envoi", () => {
    expect(xmasCupPopupEnd(base.xmasMatchTimes)).toBe("2026-12-26T02:00:00.000Z");
  });
  it("repli sans match", () => {
    expect(xmasCupPopupEnd([])).toBe(XMAS_CUP_POPUP_FALLBACK_END);
    expect(xmasCupPopupEnd([null])).toBe(XMAS_CUP_POPUP_FALLBACK_END);
  });
});

describe("resolveXmasCupPopup", () => {
  it("visiteur et connecté", () => {
    expect(resolveXmasCupPopup(base)?.audience).toBe("guest");
    expect(resolveXmasCupPopup({ ...base, authenticated: true })?.audience).toBe("user");
  });
  it("pas de popup hors DAILY_MATCH ou sans série du 25", () => {
    expect(resolveXmasCupPopup({ ...base, competitionType: "NBA_CUP" })).toBeNull();
    expect(resolveXmasCupPopup({ ...base, competitionType: null })).toBeNull();
    expect(resolveXmasCupPopup({ ...base, hasXmasSeries: false })).toBeNull();
  });
  it("s'arrête au dernier coup d'envoi", () => {
    expect(resolveXmasCupPopup({ ...base, nowMs: Date.parse("2026-12-26T01:59:59Z") })).not.toBeNull();
    expect(resolveXmasCupPopup({ ...base, nowMs: Date.parse("2026-12-26T02:00:00Z") })).toBeNull();
  });
  it("repli : visible jusqu'au 26/12 05:00 Paris", () => {
    const input = { ...base, xmasMatchTimes: [] };
    expect(resolveXmasCupPopup({ ...input, nowMs: Date.parse("2026-12-26T03:59:00Z") })).not.toBeNull();
    expect(resolveXmasCupPopup({ ...input, nowMs: Date.parse("2026-12-26T04:00:00Z") })).toBeNull();
  });
});
