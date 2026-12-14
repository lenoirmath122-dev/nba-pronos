import { describe, expect, it } from "vitest";
import { comboInPeriod, toXmasComboView } from "./competitionBonus";

const view = toXmasComboView({
  points: 30,
  detail: { goodWinners: 4, multiplier: 1.5, basePoints: 60 },
  created_at: "2026-12-26T06:12:03.123+00:00",
});

describe("toXmasComboView", () => {
  it("lit le détail jsonb", () => {
    expect(view).toMatchObject({ points: 30, goodWinners: 4, multiplier: 1.5, basePoints: 60 });
  });
  it("détail absent : valeurs neutres", () => {
    expect(toXmasComboView({ points: 5, detail: null, created_at: "2026-12-26T06:00:00Z" })).toMatchObject({
      goodWinners: 0,
      multiplier: 1,
      basePoints: 0,
    });
  });
});

describe("comboInPeriod", () => {
  it("rattaché au récap dont la fenêtre contient le calcul (formats ISO différents)", () => {
    expect(comboInPeriod(view, { startIso: "2026-12-25T09:00:00.000Z", endIso: "2026-12-26T09:00:00.000Z" })).toBe(view);
  });
  it("hors fenêtre ou absent : null", () => {
    expect(comboInPeriod(view, { startIso: "2026-12-26T09:00:00.000Z", endIso: "2026-12-27T09:00:00.000Z" })).toBeNull();
    expect(comboInPeriod(null, { startIso: "2026-12-25T09:00:00.000Z", endIso: "2026-12-26T09:00:00.000Z" })).toBeNull();
  });
});
