import { describe, expect, it } from "vitest";
import { comboForRecap, toXmasComboView } from "./competitionBonus";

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

describe("comboForRecap", () => {
  it("rattaché au récap du 26/12 seulement", () => {
    expect(comboForRecap(view, "2026-12-26")).toBe(view);
    expect(comboForRecap(view, "2026-12-27")).toBeNull();
    expect(comboForRecap(null, "2026-12-26")).toBeNull();
  });
});
