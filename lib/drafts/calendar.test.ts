import { beforeEach, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, unknown>());
const getMatchesByDate = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (load: () => Promise<unknown>, key: string[]) => async () => {
    const id = key.join("|");
    if (!store.has(id)) store.set(id, await load());
    return store.get(id);
  },
}));
vi.mock("@/lib/nba/client", () => ({ getMatchesByDate, normalizeMatchStatus: () => ({ recognized: true, status: "SCHEDULED" }) }));
vi.mock("@/lib/supabase/service", () => {
  const rows = [{ internal_id: "A", source_ref: "1" }, { internal_id: "B", source_ref: "2" }];
  const query = { select: () => query, eq: () => query, then: (ok: (v: unknown) => void) => ok({ data: rows, error: null }) };
  return { getServiceClient: () => ({ from: () => query }) };
});

import { calendarFetcher } from "./calendar";

const match = { id: 9, date: "2027-01-06T00:00:00Z", state: { description: "x" }, homeTeam: { id: 1 }, awayTeam: { id: 2 } };
const games = [{ ref: "9", date: "2027-01-06T00:00:00.000Z", home: "A", away: "B" }];

beforeEach(() => {
  store.clear();
  getMatchesByDate.mockReset().mockResolvedValue({ data: [match], requestsRemaining: 40 });
});

it("ne redemande pas un jour déjà lu, même pour un autre brouillon", async () => {
  expect(await (await calendarFetcher({ reuse: true }))("2027-01-05")).toEqual({ games, requestsRemaining: 40 });
  expect(await (await calendarFetcher({ reuse: true }))("2027-01-05")).toEqual({ games, requestsRemaining: null });
  expect(getMatchesByDate).toHaveBeenCalledTimes(1);
});

it("relit toujours le calendrier pour le contrôle des horaires", async () => {
  await (await calendarFetcher({ reuse: true }))("2027-01-05");
  await (await calendarFetcher())("2027-01-05");
  expect(getMatchesByDate).toHaveBeenCalledTimes(2);
});
