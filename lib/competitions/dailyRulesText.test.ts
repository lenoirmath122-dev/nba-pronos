import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dailyRulesText } from "./dailyRulesText";
import { DEFAULT_PUBLICATION_RULE } from "./settings";

const row = { starts_on: "2027-01-04", ends_on: "2027-01-31", off_days: [], publish_from: "2027-01-01", publish_window_days: 3 };

describe("texte du Match du jour", () => {
  it("suit les réglages réels", () => {
    const [first, second] = dailyRulesText({ ...row, draw_mode: "MANUAL" }, false);
    expect(first).toContain("choisi par l'équipe");
    expect(first).not.toContain("au hasard");
    expect(second).toContain("3 prochains jours");
  });

  it("tirage au sort, plusieurs matchs, soirs sans match, tout visible", () => {
    const [first, second] = dailyRulesText({ ...row, draw_mode: "RANDOM", off_days: ["2027-01-10"], publish_window_days: 40 }, true);
    expect(first).toContain("tirés au hasard");
    expect(first).toContain("Pas de match le 10/01.");
    expect(second).toContain("Tous les matchs sont visibles");
  });
});

// La base applique la même règle de publication que lib/dates/paris.ts, avec les
// mêmes valeurs de repli.
describe("garde de publication en base", () => {
  const sql = readFileSync("supabase/migrations/20261226090000_competition_announcements.sql", "utf8");

  it("reprend les valeurs de repli du code", () => {
    expect(sql).toContain(`date '${DEFAULT_PUBLICATION_RULE.firstPublishDay}'`);
    expect(sql).toContain(`coalesce(c.publish_window_days, ${DEFAULT_PUBLICATION_RULE.windowDays})`);
    expect(sql).toContain("interval '10 hours'");
  });

  it("couvre les pronos de match et les pronos perso", () => {
    expect(sql).toContain("before insert or update on public.match_predictions");
    expect(sql).toContain("on public.bets");
  });
});
