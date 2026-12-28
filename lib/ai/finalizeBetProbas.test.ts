import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./recalcStoredBet", async (original) => ({ ...(await original<typeof import("./recalcStoredBet")>()), recalcStoredBet: vi.fn() }));
vi.mock("./structureAndScoreBet", () => ({
  resolveMatchTeamNames: vi.fn(async () => ["Heat", "Celtics"]),
  resolveSeriesHomeCourtTeam: vi.fn(async () => null),
  resolveMatchTeams: vi.fn(async () => ({ homeTeamId: "h", awayTeamId: "a", homeTeamName: "Celtics", awayTeamName: "Heat", nbaDate: "2026-12-31" })),
}));
const db = { bets: [] as Record<string, unknown>[], matches: [] as Record<string, unknown>[], rpc: vi.fn() };
vi.mock("@/lib/supabase/service", () => ({
  getServiceClient: () => ({
    from: (table: "bets" | "matches") => {
      const filters: ((r: Record<string, unknown>) => boolean)[] = [];
      const query = {
        select: () => query,
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), query),
        is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), query),
        in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), query),
        then: (ok: (x: unknown) => unknown) => ok({ data: db[table].filter((r) => filters.every((f) => f(r))), error: null }),
      };
      return query;
    },
    rpc: db.rpc,
  }),
}));
import { finalizeDueBetProbas } from "./finalizeBetProbas";
import { recalcStoredBet } from "./recalcStoredBet";

const NOW = new Date("2026-12-31T18:05:00Z");
const row = (id: string, fields: Record<string, unknown> = {}) => ({
  id, scope: "MATCH", match_id: "m1", series_id: "s1", validated_at: "v", status: "VALIDATED", is_calculable: true,
  is_admin_corrected: false, difficulty_fixed_by_admin: false, validated_by_admin_id: null, final_proba_at: null,
  structured_player_id: 7, structured_stat: "pts", structured_threshold: 24, structured_comparison: "OVER", ...fields,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.matches = [{ id: "m1", series_id: "s1", status: "IN_PROGRESS", scheduled_at: "2026-12-31T18:00:00Z" }];
  db.rpc.mockResolvedValue({ data: "DONE", error: null });
  vi.mocked(recalcStoredBet).mockResolvedValue({ kind: "PROBA", proba: 0.3 });
});

describe("finalizeDueBetProbas", () => {
  it("paris identiques : un seul calcul, même proba pour tous", async () => {
    db.bets = [row("1"), row("2"), row("3", { structured_threshold: 29 })];
    const summary = await finalizeDueBetProbas({ now: NOW });
    expect(summary).toMatchObject({ due: 3, calculations: 2, failed: [], postponed: [] });
    expect(summary.finalized.sort()).toEqual(["1", "2", "3"]);
    const probas = db.rpc.mock.calls.filter(([, a]) => a.p_bet_id !== "3").map(([, a]) => [a.p_proba, a.p_difficulty]);
    expect(probas[0]).toEqual(probas[1]);
  });
  it("échec du service : aucune écriture, la proba de soumission reste", async () => {
    db.bets = [row("1")];
    vi.mocked(recalcStoredBet).mockResolvedValue({ kind: "FAILED" });
    expect(await finalizeDueBetProbas({ now: NOW })).toMatchObject({ failed: ["1"], finalized: [] });
    vi.mocked(recalcStoredBet).mockRejectedValue(new Error("timeout"));
    expect(await finalizeDueBetProbas({ now: NOW })).toMatchObject({ failed: ["1"], finalized: [] });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("ignore : match pas commencé, déjà figé, fixé par un admin, résolu", async () => {
    db.matches.push({ id: "m2", series_id: "s1", status: "SCHEDULED", scheduled_at: "2027-01-01T18:00:00Z" });
    db.bets = [
      row("1", { match_id: "m2" }), row("2", { final_proba_at: "2026-12-31T18:02:00Z" }),
      row("3", { validated_by_admin_id: "x" }), row("4", { difficulty_fixed_by_admin: true }), row("5", { status: "WON" }),
    ];
    expect(await finalizeDueBetProbas({ now: NOW })).toMatchObject({ due: 0, calculations: 0 });
  });
  it("temps écoulé : reporté au passage suivant", async () => {
    db.bets = [row("1")];
    expect(await finalizeDueBetProbas({ now: NOW, budgetMs: -1 })).toMatchObject({ postponed: ["1"], calculations: 0 });
  });
  it("service qui ne répond pas : rend la main à l'échéance, sans rien écrire", async () => {
    db.bets = [row("1")];
    vi.mocked(recalcStoredBet).mockReturnValue(new Promise(() => {}));
    expect(await finalizeDueBetProbas({ now: NOW, budgetMs: 50 })).toMatchObject({ postponed: ["1"], finalized: [], failed: [] });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("pari série : c'est le premier match qui compte", async () => {
    db.matches = [
      { id: "g2", series_id: "s1", status: "SCHEDULED", scheduled_at: "2027-01-02T18:00:00Z" },
      { id: "g1", series_id: "s1", status: "FINISHED", scheduled_at: "2026-12-30T18:00:00Z" },
    ];
    db.bets = [row("1", { scope: "SERIES", match_id: null, structured_player_id: null })];
    expect(await finalizeDueBetProbas({ now: NOW })).toMatchObject({ due: 1, finalized: ["1"] });
  });
});
