import { describe, expect, it } from "vitest";
import { healthIssues, type HealthInput } from "./health";
import { isEligiblePlayer } from "./eligiblePlayers";
import { fetchAll } from "./fetchAll";

const ok: HealthInput = {
  latestSyncs: [{ label: "Résultats", success: true, summary: null }],
  quotaRemaining: 80,
  lowQuotaThreshold: 10,
  aiSpends: [{ label: "paris", spentUsd: 4, capUsd: 5 }],
};

describe("healthIssues", () => {
  it("rien à signaler", () => {
    expect(healthIssues(ok)).toEqual([]);
  });

  it("synchro en échec, quota bas et dépense au-delà de 80 %", () => {
    const issues = healthIssues({
      ...ok,
      latestSyncs: [{ label: "Résultats", success: false, summary: "HTTP 500" }],
      quotaRemaining: 3,
      aiSpends: [{ label: "paris", spentUsd: 4.01, capUsd: 5 }],
    });
    expect(issues).toHaveLength(3);
    expect(issues[0]).toContain("HTTP 500");
  });

  it("dépense illisible signalée", () => {
    expect(healthIssues({ ...ok, aiSpends: [{ label: "popup", spentUsd: Infinity, capUsd: 1 }] })).toEqual([
      "Dépense IA (popup) illisible",
    ]);
  });
});

describe("isEligiblePlayer", () => {
  const player = { status: "ACTIVE", role: "PLAYER", is_test: false };
  it("exclut admins, comptes de test et comptes non actifs", () => {
    expect(isEligiblePlayer(player)).toBe(true);
    expect(isEligiblePlayer({ ...player, role: "ADMIN" })).toBe(false);
    expect(isEligiblePlayer({ ...player, is_test: true })).toBe(false);
    expect(isEligiblePlayer({ ...player, status: "PENDING" })).toBe(false);
  });
});

describe("fetchAll", () => {
  it("enchaîne les pages jusqu'à une page incomplète", async () => {
    const rows = [1, 2, 3, 4, 5];
    const result = await fetchAll<number>(async (from, to) => ({ data: rows.slice(from, to + 1) }), 2);
    expect(result).toEqual(rows);
  });
});
