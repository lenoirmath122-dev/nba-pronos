import { describe, expect, it } from "vitest";
import { fakeSupabase } from "./fakeSupabase";
import { buildNightJournalFacts } from "./index";
import { loadEditorialMemory, loadNightInput, subjectInMatch } from "./load";
import { COMP, NOW_MS, RECAP_DATE, TEAMS, U1, U2, U3, U_TEST, nightDb, upcomingStub } from "./testDb";
import { NOT_IN_MATCH_RESOLUTION_REASON } from "@/lib/ai/resolveNotInMatchBets";
import type { SupabaseClient } from "@supabase/supabase-js";

const deps = { getTeams: async () => TEAMS, loadUpcoming: upcomingStub as never };
const asClient = (c: ReturnType<typeof fakeSupabase>) => c as unknown as SupabaseClient;
const competition = { id: COMP, name: "Christmas Cup", themeKey: "christmas" };

describe("loadNightInput", () => {
  it("lit la fenêtre veille 10h → jour 10h, sans brouillons ni matchs hors fenêtre", async () => {
    const { input } = await loadNightInput(asClient(fakeSupabase(nightDb())), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    expect(input.matches.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(input.matches[0]).toMatchObject({ home: { abbr: "BOS", name: "Celtics" }, away: { abbr: "NYK" }, homeScore: 112, status: "FINISHED" });
    expect(input.matches[1].quarterScores).toEqual({ home: [25, 25, 25, 25], away: [30, 30, 25, 25] });
    expect(input.predictions).toHaveLength(5); // le brouillon incomplet de U3 est exclu
    expect(input.predictions.every((p) => p.status !== "DRAFT")).toBe(true);
    expect(input.predictions.find((p) => p.playerId === U1 && p.matchId === "m1")).toMatchObject({ predictedWinner: "BOS", pointsAwarded: 8, scored: true });
    expect(input.bets.map((b) => b.description)).toEqual(["Tatum 30 points", "LeBron 25 points"]); // brouillon exclu
    expect(input.nextMatch).toMatchObject({ home: { abbr: "NYK" }, away: { abbr: "LAL" } });
    expect(input.nightId).toBe("christmas-2026-12-18");
    expect(input.players.find((p) => p.id === U3)?.popupMentionsOptOut).toBe(true);
    expect(input.players.find((p) => p.id === U_TEST)).toBeUndefined(); // aucun usage hors de la nuit
  });

  it("prono complet jamais validé : compté comme au classement ; incomplet : ignoré", async () => {
    const db = nightDb();
    const rows = db.match_predictions as Record<string, unknown>[];
    const played = rows.find((p) => p.user_id === U1 && p.match_id === "m1")!;
    played.status = "DRAFT";
    const { input } = await loadNightInput(asClient(fakeSupabase(db)), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    expect(input.predictions.find((p) => p.playerId === U1 && p.matchId === "m1")).toMatchObject({ status: "LOCKED", pointsAwarded: 8, scored: true });
    expect(buildNightJournalFacts(input).avertissements.map((w) => w.code)).not.toContain("ecart_total");
    played.predicted_margin = null;
    const incomplete = await loadNightInput(asClient(fakeSupabase(db)), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    expect(incomplete.input.predictions.some((p) => p.playerId === U1 && p.matchId === "m1")).toBe(false);
  });

  it("prend le dernier snapshot STRICTEMENT antérieur comme classement d'avant", async () => {
    const { input } = await loadNightInput(asClient(fakeSupabase(nightDb())), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    const before = Object.fromEntries(input.standingsBefore.map((r) => [r.playerId, r.total]));
    expect(before).toEqual({ [U1]: 20, [U2]: 20, [U3]: 20 });
    expect(input.standingsAfter.find((r) => r.playerId === U2)).toMatchObject({ total: 35, correctMatchWinners: 4, exactMargins: 0 });
  });

  it("paris de la veille résolus après le snapshot : comptés avant la nuit, pas dedans (02/01/2027)", async () => {
    const db = nightDb();
    for (const s of db.leaderboard_snapshots) s.created_at = `${s.snapshot_date}T08:00:45.000Z`;
    const score = db.user_scores.find((s) => s.user_id === U1)!;
    score.total_points += 9;
    const late = { user_id: U1, match_id: "m0", competition_id: COMP, description: "retard", status: "WON", points_awarded: 9, resolved_at: "2026-12-17T10:12:50.000Z", is_admin_corrected: false };
    db.bets.push(late);
    // Pari de la nuit en cours, lui aussi résolu après le snapshot : reste dans la nuit.
    db.bets.find((b) => b.user_id === U2)!.resolved_at = "2026-12-18T05:00:00.000Z";
    const load = () => loadNightInput(asClient(fakeSupabase(db)), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    const codes = (i: Awaited<ReturnType<typeof load>>) => buildNightJournalFacts(i.input).avertissements.map((w) => w.code);

    const night = await load();
    expect(Object.fromEntries(night.input.standingsBefore.map((r) => [r.playerId, r.total]))).toEqual({ [U1]: 29, [U2]: 20, [U3]: 20 });
    expect(codes(night)).not.toContain("ecart_total");

    // Déjà compté par le snapshot : pas ajouté deux fois. Un vrai écart bloque toujours.
    late.resolved_at = "2026-12-17T06:00:00.000Z";
    expect(codes(await load())).toContain("ecart_total");
  });

  it("sans snapshot : tout le monde partait de zéro (premier classement)", async () => {
    const db = nightDb();
    db.leaderboard_snapshots = [];
    const { input } = await loadNightInput(asClient(fakeSupabase(db)), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    expect(input.standingsBefore.every((r) => r.total === 0)).toBe(true);
    expect(input.standingsBefore).toHaveLength(3);
  });

  it("calcule subjectInMatch pour l'avertissement bonus_joueur_absent", async () => {
    const { input } = await loadNightInput(asClient(fakeSupabase(nightDb())), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    expect(input.bets.find((b) => b.playerId === U2)?.subjectInMatch).toBe(true);
    expect(input.bets.find((b) => b.playerId === U3)?.subjectInMatch).toBe(false);
    const facts = buildNightJournalFacts(input);
    expect(facts.avertissements.map((w) => w.code)).toContain("bonus_joueur_absent");
    expect(facts.bloque).toBe(false); // les points par élément collent au classement
  });

  it("subjectInMatch : faux seulement pour la résolution « absent de la feuille »", () => {
    expect(subjectInMatch("LOST", NOT_IN_MATCH_RESOLUTION_REASON)).toBe(false);
    expect(subjectInMatch("LOST", "Tatum : 12 points")).toBe(true);
    expect(subjectInMatch("WON", null)).toBe(true);
    expect(subjectInMatch("VALIDATED", null)).toBeNull();
  });

  it("départage identique au classement de l'appli (bons vainqueurs, puis écarts exacts)", async () => {
    const db = nightDb();
    // Même total après la nuit : le départage doit trancher comme assignRanks.
    db.user_scores = [
      { competition_id: COMP, user_id: U1, total_points: 33, correct_match_winners: 5, exact_margins: 1, bracket_points: 0 },
      { competition_id: COMP, user_id: U2, total_points: 33, correct_match_winners: 6, exact_margins: 0, bracket_points: 0 },
      { competition_id: COMP, user_id: U3, total_points: 33, correct_match_winners: 5, exact_margins: 1, bracket_points: 0 },
    ];
    const { input } = await loadNightInput(asClient(fakeSupabase(db)), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps);
    const facts = buildNightJournalFacts(input);
    expect(facts.joueurs[U2].rang).toMatchObject({ rang: 1, exAequo: false });
    // U1 et U3 : égalité complète, rang partagé.
    expect(facts.joueurs[U1].rang).toMatchObject({ rang: 2, exAequo: true });
    expect(facts.joueurs[U3].rang).toMatchObject({ rang: 2, exAequo: true });
  });

  it("une erreur de lecture est signalée, jamais avalée", async () => {
    const client = fakeSupabase(nightDb());
    const original = client.from;
    client.from = ((t: string) => {
      const b = original(t);
      if (t === "match_predictions") b.then = (res: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "boom" } }).then(res);
      return b;
    }) as never;
    await expect(loadNightInput(asClient(client), { competition, recapDate: RECAP_DATE, nowMs: NOW_MS }, deps)).rejects.toThrow(/pronos.*boom/);
  });
});

describe("loadEditorialMemory", () => {
  const content = (titre: string, categorie: string, chute: string) => ({
    league: { titre, bilan: { texte: "bilan" }, sections: [{ categorie, chute, hidden: false, featuredUserIds: [U1] }, { categorie: "le_troupeau", chute: "x", hidden: true, featuredUserIds: [] }] },
  });
  it("rend les 7 dernières éditions publiées avant la date, la plus récente en dernier", async () => {
    const db = nightDb();
    const mk = (date: string, status: string, n: number) => ({ id: `e${n}`, competition_id: COMP, recap_date: date, status, content: content(`T${n}`, "mvp_de_la_nuit", `chute ${n}`) });
    db.night_journal_editions = [
      ...Array.from({ length: 8 }, (_, i) => mk(`2026-12-${String(9 + i).padStart(2, "0")}`, "PUBLISHED", i + 1)),
      mk("2026-12-18", "PUBLISHED", 20), // même jour : jamais dans sa propre mémoire
      mk("2026-12-17", "DRAFT", 21), // brouillon : pas de mémoire
    ];
    db.night_journal_user_editions = [{ edition_id: "e8", user_id: U1, content: { editorial: { titre: "Ta nuit" } } }];
    const mem = await loadEditorialMemory(asClient(fakeSupabase(db)), COMP, RECAP_DATE);
    expect(mem.editorial).toHaveLength(7);
    expect(mem.editorial[6].titre).toBe("T8");
    expect(mem.editorial[0].titre).toBe("T2");
    expect(mem.editorial[6].titresPerso).toEqual(["Ta nuit"]);
    expect(mem.editorial[6].categories).toEqual(["mvp_de_la_nuit"]); // rubrique masquée ignorée
    expect(mem.selection[0].categories).toEqual(["mvp_de_la_nuit"]); // sélection : plus récente d'abord
    expect(mem.selection[0].featured).toEqual([U1]);
  });
});
