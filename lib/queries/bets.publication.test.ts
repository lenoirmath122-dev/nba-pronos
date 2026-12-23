import { describe, expect, it, vi } from "vitest";
import { getNewBetFormData } from "./bets";

// Le formulaire de pari ne reçoit ni l'affiche ni l'horaire d'un jour non publié.

const tables: Record<string, unknown[]> = {
  series: [
    { id: "visible", round: "DAILY", team1_id: "t1", team2_id: "t2" },
    { id: "cache", round: "DAILY", team1_id: "t3", team2_id: "t4" },
  ],
  matches: [
    { id: "m1", series_id: "visible", game_number: 1, scheduled_at: "2099-01-01T00:00:00Z" },
    { id: "m2", series_id: "cache", game_number: 1, scheduled_at: "2099-01-09T00:00:00Z" },
  ],
  bets: [],
  teams: [
    { id: "t1", abbreviation: "BOS" },
    { id: "t2", abbreviation: "NYK" },
    { id: "t3", abbreviation: "LAL" },
    { id: "t4", abbreviation: "DEN" },
  ],
};

vi.mock("@/lib/queries/dailyVisibility", () => ({ hiddenSeriesIds: async () => ["cache"] }));
vi.mock("@/lib/supabase/server", () => ({
  getServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    from(table: string) {
      const result = { data: tables[table] ?? [], error: null };
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        maybeSingle: async () => ({ data: { id: "comp", type: "DAILY_MATCH" }, error: null }),
        then: (resolve: (v: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return chain;
    },
  }),
}));

describe("formulaire de pari et jours non publiés", () => {
  it("n'envoie que les matchs publiés", async () => {
    const data = await getNewBetFormData("m2");
    expect(data.bootstrap?.seriesOptions.map((s) => s.seriesId)).toEqual(["visible"]);
    expect(JSON.stringify(data.bootstrap)).not.toMatch(/LAL|2099-01-09|"m2"/);
    expect(data.shortcutClosed).toBe("MATCH");
  });
});
