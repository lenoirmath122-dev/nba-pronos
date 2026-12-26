import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeSupabase } from "./fakeSupabase";
import { buildNightJournalFacts } from "./index";
import { comboTable, personalMatches } from "./compose";
import { loadNightInput } from "./load";
import { COMP, NOW_MS, RECAP_DATE, TEAMS, nightDb, upcomingStub } from "./testDb";
import { bet, match, night, player, pred, standings, team } from "./testFixtures";
import type { NbaLine, NightInput } from "./types";
import { buildCodeBook, buildLeaguePacket } from "./writer/anonymize";
import { createNightJournalWriter } from "./writer";
import type { LlmRequest } from "./writer/provider";

const line = (joueur: string, equipe: string, points: number, rebonds: number, passes: number): NbaLine => ({
  joueur, equipe, points, rebonds, passes, interceptions: 0, contres: 0, troisPoints: 2, tirs: "10 sur 24",
});

/** Trois matchs du 25/12/2026 (vrais scores), pronos et paris inventés. */
function christmas(over: Partial<NightInput> = {}): NightInput {
  const ids = ["zz-a", "zz-b", "zz-c", "zz-d"];
  return night({
    competition: { label: "Christmas Cup", theme: "christmas" },
    recapDate: "2026-12-26",
    matches: [
      match("m1", { home: team("NYK"), away: team("SAS"), homeScore: 91, awayScore: 93, quarterScores: { home: [18, 24, 19, 30], away: [21, 33, 14, 25] },
        stats: { meilleurs: [line("Victor Wembanyama", "SAS", 41, 13, 0), line("Jalen Brunson", "NYK", 32, 7, 5)], dernierPanier: { joueur: "Josh Hart", equipe: "NYK" }, buzzerBeater: false } }),
      match("m2", { home: team("LAL"), away: team("PHI"), homeScore: 104, awayScore: 126, quarterScores: { home: [39, 22, 27, 16], away: [26, 37, 32, 31] },
        stats: { meilleurs: [line("Tyrese Maxey", "PHI", 29, 4, 4)], dernierPanier: null, buzzerBeater: false } }),
      match("m3", { home: team("GSW"), away: team("DEN"), homeScore: 108, awayScore: 116, stats: null }),
    ],
    players: ids.map((i) => player(i)),
    predictions: [
      ...["m1", "m2", "m3"].map((m) => pred("zz-a", { matchId: m, predictedWinner: "SAS" })),
      ...["zz-b", "zz-c", "zz-d"].map((u) => pred(u, { matchId: "m1", predictedWinner: "NYK", isWinnerCorrect: false, winnerPoints: 0, pointsAwarded: 0, marginDiff: null })),
    ],
    bets: [
      bet("zz-b", { matchId: "m1", description: "Wembanyama marque au moins 40 points", resolutionReason: "Victor Wembanyama a marqué 41 points.", pointsAwarded: 12 }),
      bet("zz-c", { matchId: "m2", description: "Maxey marque au moins 30 points", status: "LOST", pointsAwarded: 0, resolutionReason: "Tyrese Maxey a marqué 29 points." }),
      bet("zz-d", { matchId: "m2", description: "PHI gagne de 20", pointsAwarded: 6, resolutionReason: "Écart de 22." }),
    ],
    competitionBonuses: [{ playerId: "zz-a", label: "Combo de Noël", pointsAwarded: 5, detail: { pointsDesPronos: 9, bonsVainqueurs: 4, multiplicateur: 1.5 } }],
    ...standings({ "zz-a": 10, "zz-b": 10, "zz-c": 10, "zz-d": 10 }, { "zz-a": 14, "zz-b": 12, "zz-d": 6 }),
    ...over,
  });
}

describe("grande nuit : sélection", () => {
  it("un récit par match dès 3 matchs, aucun à 2", () => {
    const f = buildNightJournalFacts(christmas());
    expect(f.rubriques.filter((r) => r.categorie === "le_match").map((r) => r.surtitre)).toEqual(["NYK 91–93 SAS", "LAL 104–126 PHI", "GSW 108–116 DEN"]);
    const two = christmas();
    two.matches = two.matches.slice(0, 2);
    expect(buildNightJournalFacts(two).rubriques.some((r) => r.categorie === "le_match")).toBe(false);
  });

  it("scénario calculé par le code, dernier panier seulement s'il est du vainqueur", () => {
    const [m1, , m3] = buildNightJournalFacts(christmas()).rubriques.filter((r) => r.categorie === "le_match");
    expect(m1.faits).toMatchObject({ scoreMiTemps: "42-54", scoreApresTroisQuarts: "61-68", vainqueur: "SAS", ecart: 2 });
    expect(m1.faits).not.toHaveProperty("dernierPanierDuMatch"); // Hart (NYK) a perdu
    expect(m3.faits).toMatchObject({ feuilleDeMatchNba: [], scoreMiTemps: null }); // feuille absente : pas d'erreur
  });

  it("un pari raconté dans une rubrique ne l'est pas dans le récit du match", () => {
    const f = buildNightJournalFacts(christmas());
    const told = f.rubriques.filter((r) => r.categorie !== "le_match").flatMap((r) => (r.faits.bonus as { enonce?: string } | undefined)?.enonce ?? []);
    const inMatches = f.rubriques.filter((r) => r.categorie === "le_match").flatMap((r) => (r.faits.paris as { enonce: string }[]).map((p) => p.enonce));
    expect(told).toContain("Wembanyama marque au moins 40 points");
    expect(inMatches.filter((e) => told.includes(e))).toEqual([]);
    expect(inMatches).toContain("PHI gagne de 20");
  });

  it("le combo a sa rubrique et sa part est isolée chez le MVP", () => {
    const f = buildNightJournalFacts(christmas());
    expect(f.bloque).toBe(false);
    const by = Object.fromEntries(f.rubriques.map((r) => [r.categorie, r]));
    expect(by.le_combo).toMatchObject({ surtitre: "Combo de Noël", joueurs: ["zz-a"], faits: { joueursRecompenses: 1, pointsDistribues: 5 } });
    expect(f.rubriques[0].categorie).toBe("le_combo");
    expect(by.mvp_de_la_nuit.faits.bonusCompetition).toMatchObject([{ label: "Combo de Noël", points: 5 }]);
    expect(by.mvp_de_la_nuit.faits).not.toHaveProperty("rang.total");
  });

  it("un joueur qui refuse d'être cité n'apparaît ni dans un match ni dans le combo", () => {
    const f = buildNightJournalFacts(christmas({ players: ["zz-a", "zz-b", "zz-c", "zz-d"].map((i) => player(i, { popupMentionsOptOut: true })) }));
    expect(f.rubriques.flatMap((r) => r.joueurs)).toEqual([]);
  });
});

describe("grande nuit : combo et Ma nuit, écrits par le code", () => {
  it("tableau du combo : paliers, calcul arrondi, tous les récompensés", () => {
    const d = (pointsDesPronos: number, bonsVainqueurs: number, multiplicateur: number) => ({ pointsDesPronos, bonsVainqueurs, multiplicateur });
    const facts = buildNightJournalFacts(
      christmas({
        players: [player("zz-a"), player("zz-b"), player("zz-c", { popupMentionsOptOut: true }), player("zz-d")],
        competitionBonuses: [
          { playerId: "zz-d", label: "Combo de Noël", pointsAwarded: 8, detail: d(32, 3, 1.25) },
          { playerId: "zz-a", label: "Combo de Noël", pointsAwarded: 24, detail: d(47, 4, 1.5) },
          { playerId: "zz-c", label: "Combo de Noël", pointsAwarded: 23, detail: d(46, 4, 1.5) },
        ],
      }),
    );
    const t = comboTable(facts)!;
    expect(t.paliers.map((p) => [p.bonsVainqueurs, p.joueurs])).toEqual([[5, 0], [4, 2], [3, 1]]);
    expect(t.lignes.map((l) => [l.userId, l.points])).toEqual([["zz-a", 24], [null, 23], ["zz-d", 8]]);
    expect(t.exemple).toBe("Exemple : {{u:zz-a}} a 4 bons vainqueurs et 47 points de pronos. x1,5 ajoute la moitié, soit 23,5, arrondi à 24.");
  });

  it("sans détail du calcul : pas de tableau", () => {
    expect(comboTable(buildNightJournalFacts(christmas({ competitionBonuses: [{ playerId: "zz-a", label: "Combo de Noël", pointsAwarded: 5 }] })))).toBeNull();
  });

  it("Ma nuit cite tous les matchs, et le total tombe juste", () => {
    const facts = buildNightJournalFacts(christmas());
    for (const p of Object.values(facts.joueurs)) {
      const ms = personalMatches(facts, p);
      expect(ms.map((m) => m.score)).toEqual(["NYK 91–93 SAS", "LAL 104–126 PHI", "GSW 108–116 DEN"]);
      expect(ms.reduce((n, m) => n + m.points, 0) + p.bonusCompetition.reduce((n, b) => n + b.points, 0)).toBe(p.points);
    }
    const c = personalMatches(facts, facts.joueurs["zz-c"]);
    expect(c[1]).toMatchObject({ prono: null, resume: expect.stringContaining("Tyrese Maxey termine à 29 points."), paris: [{ statut: "raté" }] });
    expect(c[2]).toMatchObject({ prono: null, paris: [], points: 0 });
  });
});

describe("grande nuit : rédacteur", () => {
  const run = async (textOf: (categorie: string) => string) => {
    const facts = buildNightJournalFacts(christmas());
    const calls: LlmRequest[] = [];
    const out = {
      titre: "Noël en grand", chapeau: "Une nuit pleine.", intro: "La ligue a veillé.", bilan: "À demain.",
      // Ordre volontairement inversé : l'application remet le combo en tête et les matchs à la fin.
      rubriques: [...facts.rubriques].reverse().map((r) => ({ categorie: r.id ?? r.categorie, surtitre: "x", titre: "Un titre", texte: textOf(r.id ?? r.categorie), chute: "Voilà." })),
    };
    const writer = createNightJournalWriter({
      provider: { name: "fake", model: "claude-haiku-5-5", complete: async (req) => (calls.push(req), { ok: true, text: JSON.stringify(out), usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, model: "m", stopReason: "end_turn", requestId: null }) },
      deps: { spend: async () => 0, record: async () => true, sleep: async () => {} },
    });
    return { ...(await writer.writeLeague(facts, [])), calls };
  };

  it("combo en tête, matchs à la fin dans l'ordre, consignes de grande nuit, score en surtitre", async () => {
    const { article, log, calls } = await run(() => "Un récit.");
    expect(log.fallbacks).toBe(0);
    expect(article.sections[0].id).toBe("le_combo");
    expect(article.sections[0].combo?.lignes).toHaveLength(1);
    expect(article.sections.slice(-3).map((s) => s.id)).toEqual(["match_1", "match_2", "match_3"]);
    expect(article.sections.at(-3)!.surtitre).toBe("NYK 91–93 SAS");
    expect(calls[0].system).toContain("GRANDE NUIT");
    expect(calls[0].system).toContain("800 à 1100 mots");
    expect(calls[0].system).not.toContain("300 à 450 mots");
  });

  it("un chiffre pris au match d'à côté ne fait tomber que ce récit", async () => {
    // 41 (Wembanyama) existe dans le paquet, mais pas dans le match 2.
    const { article, log } = await run((c) => (c === "match_1" ? "Wembanyama finit à 41 points, les deux équipes au coude à coude." : c === "match_2" ? "Maxey finit à 41 points." : "Un récit."));
    const src = Object.fromEntries(article.sections.map((s) => [s.id, s.source]));
    expect(src).toMatchObject({ match_1: "ai", match_2: "template", match_3: "ai" });
    expect(article.sections.find((s) => s.id === "match_2")!.texte).toContain("Tyrese Maxey : 29 points");
    expect(log.fallbacks).toBe(1);
  });

  it("la feuille de match n'est envoyée qu'une fois", () => {
    const facts = buildNightJournalFacts(christmas());
    const { packet } = buildLeaguePacket(facts, [], buildCodeBook(facts), []);
    expect(JSON.stringify(packet).split('"Jalen Brunson"').length - 1).toBe(1);
  });
});

describe("grande nuit : lecture des feuilles de match", () => {
  const load = async (withStats: boolean) => {
    const db = nightDb();
    db.matches.push({ ...db.matches[0], id: "m3", scheduled_at: "2026-12-18T04:00:00.000Z" });
    if (withStats) {
      db.entity_mappings = [{ entity_type: "MATCH", source_type: "NBA_API", internal_id: "m1", source_ref: "g1" }];
      const box = (player_id: number, team_id: number, pts: number) => ({ game_id: "g1", player_id, team_id, pts, reb: 5, ast: 5, stl: 0, blk: 0, fg3m: 1, fgm: 8, fga: 15 });
      db.stats_box_scores = [box(1, 10, 30), box(2, 10, 20), box(3, 10, 10), box(4, 10, 2), box(5, 20, 25)];
      db.stats_matchs = [{ game_id: "g1", had_buzzer_beater: false, last_basket_player_id: 4 }];
      db.stats_joueurs = [1, 2, 3, 4, 5].map((n) => ({ player_id: n, first_name: "P", family_name: `N${n}` }));
      db.stats_equipes = [{ team_id: 10, tricode: "BOS" }, { team_id: 20, tricode: "NYK" }];
    }
    const { input } = await loadNightInput(fakeSupabase(db) as unknown as SupabaseClient, { competition: { id: COMP, name: "C", themeKey: "christmas" }, recapDate: RECAP_DATE, nowMs: NOW_MS }, { getTeams: async () => TEAMS, loadUpcoming: upcomingStub as never });
    return input;
  };
  it("3 meilleurs par équipe et dernier panier", async () => {
    const m1 = (await load(true)).matches.find((m) => m.id === "m1")!;
    expect(m1.stats!.meilleurs.map((l) => `${l.equipe} ${l.joueur} ${l.points} ${l.tirs}`)).toEqual(["BOS P N1 30 8 sur 15", "BOS P N2 20 8 sur 15", "BOS P N3 10 8 sur 15", "NYK P N5 25 8 sur 15"]);
    expect(m1.stats!.dernierPanier).toEqual({ joueur: "P N4", equipe: "BOS" });
  });
  it("feuilles absentes : l'édition se fait quand même", async () => {
    expect((await load(false)).matches.every((m) => m.stats === null)).toBe(true);
  });
});
