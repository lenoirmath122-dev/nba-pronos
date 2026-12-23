import { describe, expect, it, vi } from "vitest";
import type { getServerClient } from "@/lib/supabase/server";
import { publicationRules } from "@/lib/competitions/settings";
import { hiddenSeriesIds, isMatchHiddenByPublication, unpublishedDailySeriesIds } from "./dailyVisibility";

// Hors runtime Next, le cache commun retombe sur la lecture directe du client.
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: () => () => Promise.reject(new Error("hors Next")),
}));

type Supabase = Awaited<ReturnType<typeof getServerClient>>;
type Result = { data: unknown; error: { message: string } | null };

/** Faux client : un résultat par table, quelle que soit la requête. */
function fake(results: Record<string, Result>): Supabase {
  return {
    from(table: string) {
      const result = results[table];
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () => Promise.resolve(result),
        then: (resolve: (value: Result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return chain;
    },
  } as unknown as Supabase;
}

const ok = (data: unknown): Result => ({ data, error: null });
const failed: Result = { data: null, error: { message: "panne" } };
const BEFORE = Date.parse("2026-12-14T08:59:59Z");
const AFTER = Date.parse("2026-12-14T09:00:00Z");
const SERIES = { id: "d17", round: "DAILY", slot_index: 20261217, competition_id: "xmas" };

describe("unpublishedDailySeriesIds (Christmas Cup : un bloc le 14/12 à 10h Paris)", () => {
  const rows = [
    { id: "d17", slot_index: 20261217, competition_id: "xmas" },
    { id: "d23", slot_index: 20261223, competition_id: "xmas" },
    { id: "d25", slot_index: 20261225, competition_id: "xmas" },
  ];
  const rules = publicationRules([{ id: "xmas" }]);

  it("tout est masqué avant 10h Paris le 14/12, tout est visible ensuite", () => {
    // 10h Paris (CET) = 09:00Z.
    expect(unpublishedDailySeriesIds(rows, BEFORE, rules)).toEqual(["d17", "d23", "d25"]);
    expect(unpublishedDailySeriesIds(rows, AFTER, rules)).toEqual([]);
    expect(unpublishedDailySeriesIds(rows, Date.parse("2026-12-26T00:00:00Z"), rules)).toEqual([]);
  });

  it("aucune série DAILY (Playoffs/Cup) -> rien de masqué", () => {
    expect(unpublishedDailySeriesIds([], Date.now(), rules)).toEqual([]);
  });
});

describe("lecture en base : une erreur ne publie rien", () => {
  it("colonnes de réglages absentes : comportement historique", async () => {
    const db = fake({ series: ok([SERIES]), competitions: ok([{ id: "xmas" }]) });
    expect(await hiddenSeriesIds(db, BEFORE)).toEqual(["d17"]);
    expect(await hiddenSeriesIds(db, AFTER)).toEqual([]);
  });

  it("aucune série DAILY : les compétitions ne sont pas lues", async () => {
    expect(await hiddenSeriesIds(fake({ series: ok([]) }), BEFORE)).toEqual([]);
  });

  it("réglages ou séries illisibles : erreur, pas de liste vide", async () => {
    await expect(hiddenSeriesIds(fake({ series: ok([SERIES]), competitions: failed }), AFTER)).rejects.toThrow("panne");
    await expect(hiddenSeriesIds(fake({ series: failed }), AFTER)).rejects.toThrow("panne");
  });

  it("garde des actions : série illisible = match refusé", async () => {
    expect(await isMatchHiddenByPublication(fake({ series: failed }), "d17", AFTER)).toBe(true);
    const db = fake({ series: ok(SERIES), competitions: ok([{ id: "xmas" }]) });
    expect(await isMatchHiddenByPublication(db, "d17", AFTER)).toBe(false);
    expect(await isMatchHiddenByPublication(db, "d17", BEFORE)).toBe(true);
  });
});
