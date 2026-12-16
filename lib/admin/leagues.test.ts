import { describe, expect, it } from "vitest";
import { leagueFlag } from "./leagues";

describe("leagueFlag", () => {
  it("repère les ligues vides ou de test", () => {
    expect(leagueFlag([])).toBe("empty");
    expect(leagueFlag([{ isTest: true }])).toBe("test");
    expect(leagueFlag([{ isTest: true }, { isTest: false }])).toBeNull();
  });
});
