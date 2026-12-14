import { describe, expect, it } from "vitest";
import { unpublishedDailySeriesIds } from "./dailyVisibility";

describe("unpublishedDailySeriesIds (Christmas Cup : un bloc le 14/12 à 10h Paris)", () => {
  const rows = [
    { id: "d17", slot_index: 20261217 },
    { id: "d23", slot_index: 20261223 },
    { id: "d25", slot_index: 20261225 },
  ];

  it("tout est masqué avant 10h Paris le 14/12, tout est visible ensuite", () => {
    // 10h Paris (CET) = 09:00Z.
    expect(unpublishedDailySeriesIds(rows, Date.parse("2026-12-14T08:59:59Z"))).toEqual(["d17", "d23", "d25"]);
    expect(unpublishedDailySeriesIds(rows, Date.parse("2026-12-14T09:00:00Z"))).toEqual([]);
    expect(unpublishedDailySeriesIds(rows, Date.parse("2026-12-26T00:00:00Z"))).toEqual([]);
  });

  it("aucune série DAILY (Playoffs/Cup) -> rien de masqué", () => {
    expect(unpublishedDailySeriesIds([], Date.now())).toEqual([]);
  });
});
