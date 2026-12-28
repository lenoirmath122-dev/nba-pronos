import { describe, expect, it } from "vitest";
import { readCurrentWeekTheme } from "./read";

const NOW = Date.parse("2026-12-30T12:00:00Z");

function client(theme: unknown, error: unknown = null) {
  const filters: Record<string, unknown> = {};
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => ((filters[column] = value), query),
    in: async () => ({ data: [{ abbreviation: "SAS", name: "San Antonio Spurs" }] }),
    maybeSingle: async () => ({ data: theme, error }),
  };
  return { supabase: { from: () => query } as never, filters };
}

describe("readCurrentWeekTheme", () => {
  it("lit la semaine publiée en cours et nomme ses équipes", async () => {
    const { supabase, filters } = client({ name: "Semaine", question: "?", team_abbreviations: ["SAS", "XXX"] });
    expect(await readCurrentWeekTheme(supabase, "c1", NOW)).toEqual({
      weekEndDate: "2027-01-04",
      name: "Semaine",
      question: "?",
      teams: [{ abbreviation: "SAS", nickname: "Spurs" }],
    });
    expect(filters).toEqual({ competition_id: "c1", week_end_date: "2027-01-04", status: "PUBLISHED" });
  });

  it("prend les équipes comme nom quand il est vide", async () => {
    const { supabase } = client({ name: "", question: "", team_abbreviations: ["SAS"] });
    expect(await readCurrentWeekTheme(supabase, "c1", NOW)).toMatchObject({ name: "Spurs", question: "" });
  });

  it("renvoie null sans semaine, ou si la table n'existe pas", async () => {
    expect(await readCurrentWeekTheme(client(null).supabase, "c1", NOW)).toBeNull();
    expect(await readCurrentWeekTheme(client(null, { code: "42P01" }).supabase, "c1", NOW)).toBeNull();
    expect(await readCurrentWeekTheme({} as never, "c1", NOW)).toBeNull();
  });
});
