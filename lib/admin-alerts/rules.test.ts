import { describe, expect, it } from "vitest";
import { buildResolutionPush, buildValidationPush, countBetsToResolve, decideAlert, type ResolvableBet } from "./rules";

describe("textes des alertes", () => {
  it("validation : total, lien vers le pari, tag", () => {
    expect(buildValidationPush(1, "b1")).toMatchObject({
      body: "1 pari à valider.",
      url: "/admin/validation?betId=b1",
      tag: "admin-validation",
    });
    expect(buildValidationPush(3, "b3").body).toBe("3 paris à valider.");
  });

  it("résolution : total, lien, tag", () => {
    expect(buildResolutionPush(1).body).toBe("1 pari à résoudre.");
    expect(buildResolutionPush(2)).toMatchObject({
      body: "2 paris à résoudre.",
      url: "/admin/resolution",
      tag: "admin-resolution",
    });
  });
});

describe("decideAlert", () => {
  it("prévient et mémorise quand le total augmente", () => {
    expect(decideAlert(0, 2)).toEqual({ notify: true, store: true });
  });

  it("ne fait rien quand le total est inchangé", () => {
    expect(decideAlert(2, 2)).toEqual({ notify: false, store: false });
  });

  it("mémorise sans prévenir quand le total baisse, puis reprévient à la hausse", () => {
    expect(decideAlert(3, 1)).toEqual({ notify: false, store: true });
    expect(decideAlert(1, 2)).toEqual({ notify: true, store: true });
  });
});

describe("countBetsToResolve", () => {
  const bet = (over: Partial<ResolvableBet>): ResolvableBet => ({
    scope: "MATCH",
    series_id: "s1",
    match_id: "m1",
    is_calculable: false,
    ...over,
  });

  it("compte les non calculables dont le match ou la série est terminé", () => {
    const bets = [
      bet({}),
      bet({ is_calculable: null }),
      bet({ is_calculable: true }),
      bet({ match_id: "m2" }),
      bet({ scope: "SERIES", match_id: null }),
      bet({ scope: "SERIES", match_id: null, series_id: "s2" }),
    ];
    expect(countBetsToResolve(bets, new Set(["m1"]), new Set(["s2"]))).toBe(3);
  });
});
