import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { day: string; matches: unknown; fetched_at: string };
const db = vi.hoisted(() => ({ rows: new Map<string, Row>(), missing: false }));
const getMatchesByDate = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/nba/client", () => ({ getMatchesByDate, normalizeMatchStatus: () => ({ recognized: true, status: "SCHEDULED" }) }));
vi.mock("@/lib/supabase/service", () => {
  const teams = [{ internal_id: "A", source_ref: "1" }, { internal_id: "B", source_ref: "2" }];
  const error = { message: "relation absente" };
  return {
    getServiceClient: () => ({
      from: () => {
        let day = "";
        const query = {
          select: () => query,
          eq: (column: string, value: string) => {
            if (column === "day") day = value;
            return query;
          },
          maybeSingle: async () => (db.missing ? { data: null, error } : { data: db.rows.get(day) ?? null, error: null }),
          upsert: async (row: Row) => {
            if (db.missing) return { error };
            db.rows.set(row.day, row);
            return { error: null };
          },
          then: (ok: (v: unknown) => void) => ok({ data: teams, error: null }),
        };
        return query;
      },
    }),
  };
});

import { calendarFetcher } from "./calendar";

const DAY = "2027-01-05";
const match = { id: 9, date: "2027-01-06T00:00:00Z", state: { description: "x" }, homeTeam: { id: 1 }, awayTeam: { id: 2 } };
const games = [{ ref: "9", date: "2027-01-06T00:00:00.000Z", home: "A", away: "B" }];
const load = async (reuse = true) => (await calendarFetcher({ reuse }))(DAY);
const age = (days: number) => {
  const row = db.rows.get(DAY);
  if (row) row.fetched_at = new Date(Date.now() - days * 86_400_000).toISOString();
};

describe("calendrier enregistré", () => {
  beforeEach(() => {
    db.rows.clear();
    db.missing = false;
    getMatchesByDate.mockReset().mockResolvedValue({ data: [match], requestsRemaining: 40 });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("lit l'API une fois, puis la table", async () => {
    expect(await load()).toEqual({ games, requestsRemaining: 40 });
    expect(await load()).toEqual({ games, requestsRemaining: null });
    expect(getMatchesByDate).toHaveBeenCalledTimes(1);
  });

  it("relit un jour enregistré depuis plus de 7 jours", async () => {
    await load();
    age(6);
    await load();
    expect(getMatchesByDate).toHaveBeenCalledTimes(1);
    age(8);
    await load();
    expect(getMatchesByDate).toHaveBeenCalledTimes(2);
  });

  it("retient un jour sans match, une journée seulement", async () => {
    getMatchesByDate.mockResolvedValue({ data: [], requestsRemaining: 40 });
    await load();
    expect((await load()).games).toEqual([]);
    expect(getMatchesByDate).toHaveBeenCalledTimes(1);
    age(2);
    await load();
    expect(getMatchesByDate).toHaveBeenCalledTimes(2);
  });

  it("relit toujours l'API pour le contrôle des horaires, et met la table à jour", async () => {
    await load();
    getMatchesByDate.mockResolvedValue({ data: [{ ...match, date: "2027-01-06T02:00:00Z" }], requestsRemaining: 39 });
    await load(false);
    expect((await load()).games[0].date).toBe("2027-01-06T02:00:00.000Z");
    expect(getMatchesByDate).toHaveBeenCalledTimes(2);
  });

  it("continue avec l'API si la table n'existe pas encore", async () => {
    db.missing = true;
    expect(await load()).toEqual({ games, requestsRemaining: 40 });
    expect(await load()).toEqual({ games, requestsRemaining: 40 });
  });
});
