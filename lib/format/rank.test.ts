import { describe, expect, it } from "vitest";
import { formatRank, formatRankOf } from "./rank";

describe("formatRank", () => {
  it("écrit 1er puis 2e, 12e", () => {
    expect([1, 2, 12].map(formatRank)).toEqual(["1er", "2e", "12e"]);
  });
  it("ajoute le total quand il est connu", () => {
    expect(formatRankOf(12, 20)).toBe("12e sur 20");
    expect(formatRankOf(1, null)).toBe("1er");
  });
});
