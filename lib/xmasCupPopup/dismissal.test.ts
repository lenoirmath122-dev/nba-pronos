import { describe, expect, it } from "vitest";
import { closedStorageKey, doneStorageKey, isXmasCupPopupHidden, snoozeStorageKey } from "./dismissal";

describe("isXmasCupPopupHidden", () => {
  const nowMs = Date.parse("2026-12-15T12:00:00Z");
  const base = { disabled: false, done: false, snoozedUntil: null, closedThisSession: false, nowMs };

  it("visible par défaut", () => expect(isXmasCupPopupHidden(base)).toBe(false));
  it("coupe-circuit, done, fermée cette visite", () => {
    expect(isXmasCupPopupHidden({ ...base, disabled: true })).toBe(true);
    expect(isXmasCupPopupHidden({ ...base, done: true })).toBe(true);
    expect(isXmasCupPopupHidden({ ...base, closedThisSession: true })).toBe(true);
  });
  it("snooze : masquée avant l'échéance, de retour après", () => {
    expect(isXmasCupPopupHidden({ ...base, snoozedUntil: String(nowMs + 1000) })).toBe(true);
    expect(isXmasCupPopupHidden({ ...base, snoozedUntil: String(nowMs) })).toBe(false);
    expect(isXmasCupPopupHidden({ ...base, snoozedUntil: "n'importe quoi" })).toBe(false);
  });
});

describe("clés", () => {
  it("distinctes visiteur / connecté", () => {
    expect(doneStorageKey("guest")).toBe("xmas-cup-popup:guest:done");
    expect(snoozeStorageKey("user")).toBe("xmas-cup-popup:user:snoozed-until");
    expect(closedStorageKey("user")).not.toBe(closedStorageKey("guest"));
  });
});
