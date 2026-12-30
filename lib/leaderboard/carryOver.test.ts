import { beforeEach, describe, expect, it, vi } from "vitest";

const getCompetitionRows = vi.fn();
const getUserScoreRows = vi.fn();
vi.mock("@/lib/cache/commonData", () => ({
  getCompetitionRows: (...args: unknown[]) => getCompetitionRows(...args),
  getUserScoreRows: (...args: unknown[]) => getUserScoreRows(...args),
}));

import { getCarryOverUserIds, pickPreviousCompetitionId } from "./carryOver";

const COMPETITIONS = [
  { id: "cup", name: "NBA CUP 2026", status: "ARCHIVED", created_at: "2026-11-28T09:00:00Z" },
  { id: "noel", name: "Christmas Cup", status: "ARCHIVED", created_at: "2026-12-14T14:00:00Z" },
  { id: "essai", name: "Test match du jour", status: "ARCHIVED", created_at: "2026-12-20T14:00:00Z" },
  { id: "janvier", name: "Mois de janvier", status: "ACTIVE", created_at: "2026-12-28T15:00:00Z" },
];

beforeEach(() => {
  getCompetitionRows.mockReset().mockResolvedValue(COMPETITIONS);
  getUserScoreRows.mockReset().mockResolvedValue([{ user_id: "a" }, { user_id: "b" }, { user_id: "c" }]);
});

describe("pickPreviousCompetitionId", () => {
  it("prend la dernière archivée avant l'active, en ignorant les essais", () => {
    expect(pickPreviousCompetitionId(COMPETITIONS, "janvier")).toBe("noel");
  });

  it("aucune compétition antérieure : null", () => {
    expect(pickPreviousCompetitionId([COMPETITIONS[3]], "janvier")).toBeNull();
  });
});

describe("getCarryOverUserIds", () => {
  it("retire les joueurs déjà classés", async () => {
    expect(await getCarryOverUserIds({} as never, "janvier", ["b"], null)).toEqual(["a", "c"]);
    expect(getUserScoreRows).toHaveBeenCalledWith({}, "noel");
  });

  it("se limite aux membres de la ligue", async () => {
    expect(await getCarryOverUserIds({} as never, "janvier", ["b"], new Set(["b", "c"]))).toEqual(["c"]);
  });

  it("lecture en échec : liste vide, le classement n'est pas cassé", async () => {
    getCompetitionRows.mockRejectedValue(new Error("boom"));
    expect(await getCarryOverUserIds({} as never, "janvier", [], null)).toEqual([]);
  });
});
