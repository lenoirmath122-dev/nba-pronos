import { describe, expect, it } from "vitest";
import { isReminderDue, isResultWindow, reminderTargetMs } from "./schedule";

const utc = (iso: string) => Date.parse(iso);
const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

describe("reminderTargetMs (Europe/Paris)", () => {
  it("deadline après 21h : cible 20h le même soir", () => {
    // 22h Paris (21h UTC en hiver) → 20h Paris = 19h UTC
    expect(reminderTargetMs(utc("2026-12-15T21:00:00Z"))).toBe(utc("2026-12-15T19:00:00Z"));
    // 21h30 Paris
    expect(reminderTargetMs(utc("2026-12-15T20:30:00Z"))).toBe(utc("2026-12-15T19:00:00Z"));
  });

  it("deadline à 19h : deadline − 3h, 16h", () => {
    expect(reminderTargetMs(utc("2026-12-15T18:00:00Z"))).toBe(utc("2026-12-15T15:00:00Z"));
  });

  it("deadline pile à 21h : deadline − 3h (pas « après 21h »)", () => {
    expect(reminderTargetMs(utc("2026-12-15T20:00:00Z"))).toBe(utc("2026-12-15T17:00:00Z"));
  });

  it("deadline après minuit : cible 20h la veille", () => {
    // 2h Paris le 16/12 (1h UTC) → 20h Paris le 15/12 = 19h UTC
    expect(reminderTargetMs(utc("2026-12-16T01:00:00Z"))).toBe(utc("2026-12-15T19:00:00Z"));
  });

  it("heure d'été : 20h Paris = 18h UTC", () => {
    expect(reminderTargetMs(utc("2026-07-15T22:00:00Z"))).toBe(utc("2026-07-15T18:00:00Z")); // 0h Paris le 16, veille 20h
    expect(reminderTargetMs(utc("2026-07-15T20:00:00Z"))).toBe(utc("2026-07-15T18:00:00Z")); // 22h Paris
  });

  it("bascule d'heure d'automne (25/10/2026) : 20h Paris reste 20h", () => {
    expect(reminderTargetMs(utc("2026-10-24T20:00:00Z"))).toBe(utc("2026-10-24T18:00:00Z")); // été
    expect(reminderTargetMs(utc("2026-10-26T21:00:00Z"))).toBe(utc("2026-10-26T19:00:00Z")); // hiver
  });
});

describe("isReminderDue", () => {
  const deadline = utc("2026-12-15T21:00:00Z"); // 22h Paris, cible 19h UTC
  const target = utc("2026-12-15T19:00:00Z");

  it("pas avant la cible", () => {
    expect(isReminderDue(deadline, target - MIN)).toBe(false);
  });
  it("dû à la cible et dans les 45 minutes", () => {
    expect(isReminderDue(deadline, target)).toBe(true);
    expect(isReminderDue(deadline, target + 44 * MIN)).toBe(true);
  });
  it("jamais en retard après 45 minutes", () => {
    expect(isReminderDue(deadline, target + 45 * MIN)).toBe(false);
    expect(isReminderDue(deadline, target + 2 * HOUR)).toBe(false);
  });
  it("jamais une fois la deadline passée", () => {
    expect(isReminderDue(deadline, deadline)).toBe(false);
    expect(isReminderDue(deadline, deadline + MIN)).toBe(false);
  });
});

describe("isResultWindow", () => {
  it("9h à 12h Paris (exclu)", () => {
    expect(isResultWindow(utc("2026-12-15T07:59:00Z"))).toBe(false); // 8h59
    expect(isResultWindow(utc("2026-12-15T08:00:00Z"))).toBe(true); // 9h
    expect(isResultWindow(utc("2026-12-15T10:59:00Z"))).toBe(true); // 11h59
    expect(isResultWindow(utc("2026-12-15T11:00:00Z"))).toBe(false); // 12h
  });
  it("en été aussi", () => {
    expect(isResultWindow(utc("2026-07-15T07:00:00Z"))).toBe(true); // 9h Paris
    expect(isResultWindow(utc("2026-07-15T10:00:00Z"))).toBe(false); // 12h Paris
  });
});
