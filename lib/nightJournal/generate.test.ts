import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeSupabase, reserveRpc, type FakeDb } from "./fakeSupabase";
import { AUTO_PUBLISH_HELD, decidePublication, generateNightJournal, isTransientlyBlocked, parseNightJournalSettings, snapshotOf, STALE_GENERATING_MS, type GenerateDeps } from "./generate";
import { buildNightJournalFacts, templateLeagueArticle, templatePersonalEditorial } from "./index";
import { journalWeekEndDate } from "@/lib/weeklyTheme/week";
import type { LeagueArticle, NightJournalWriter, WriterLog } from "./content";
import { loadNightInput } from "./load";
import { COMP, NOW_MS, RECAP_DATE, TEAMS, U1, U2, U3, nightDb, upcomingStub } from "./testDb";

const log = (over: Partial<WriterLog> = {}): WriterLog => ({ provider: "stub", model: "stub-1", promptVersion: "p1", calls: 1, inputTokens: 10, outputTokens: 5, costUsd: 0.01, latencyMs: 1, fallbacks: 0, warnings: [], ...over });

/** Rédacteur simulé : gabarits, sans aucun appel réseau. Enregistre ce qu'il reçoit. */
function stubWriter(seen: { existing: (LeagueArticle | null)[]; league: number; personal: number } = { existing: [], league: 0, personal: 0 }) {
  const factory: NonNullable<GenerateDeps["writer"]> = (existingLeague) => {
    seen.existing.push(existingLeague);
    const writer: NightJournalWriter = {
      async writeLeague(facts) {
        seen.league += 1;
        const article = { ...templateLeagueArticle(facts), titre: "Titre IA", source: "ai" as const };
        // Sections verrouillées de l'édition précédente : reprises telles quelles (comme le vrai rédacteur).
        article.sections = article.sections.map((s) => existingLeague?.sections.find((e) => e.locked && e.categorie === s.categorie) ?? s);
        if (existingLeague) article.motDeMathieu = existingLeague.motDeMathieu;
        return { article, log: log() };
      },
      async writePersonal(facts, ids) {
        seen.personal += 1;
        return { editions: Object.fromEntries(ids.map((id) => [id, { ...templatePersonalEditorial(facts, id), source: "ai" as const }])), log: log({ fallbacks: 1 }) };
      },
    };
    return writer;
  };
  return { factory, seen };
}

function setup(over: Parameters<typeof nightDb>[0] = {}) {
  const db = nightDb(over);
  const client = fakeSupabase(db, { night_journal_reserve: reserveRpc(db) });
  const stub = stubWriter();
  const deps: GenerateDeps = { client: client as unknown as SupabaseClient, writer: stub.factory, load: { getTeams: async () => TEAMS, loadUpcoming: upcomingStub as never } };
  return { db, client, stub, deps };
}
const editions = (db: FakeDb) => db.night_journal_editions;

describe("generateNightJournal", () => {
  it("fige le nom et les couleurs de la semaine publiée dans l'édition", async () => {
    const { db, deps } = setup();
    db.weekly_themes = [
      { competition_id: COMP, week_end_date: journalWeekEndDate(RECAP_DATE), status: "PUBLISHED", name: "Semaine test", question: "?", team_abbreviations: ["SAS", "GSW"] },
    ];
    await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    expect(editions(db)[0].content.week).toEqual({ name: "Semaine test", colors: ["#4F585E", "#1D428A"] });
  });

  it("génère une édition en brouillon par défaut, avec les éditions « Ma nuit »", async () => {
    const { db, deps, stub } = setup();
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    expect(res).toMatchObject({ action: "generated", status: "DRAFT", version: 1, recapDate: RECAP_DATE });
    const [ed] = editions(db);
    expect(ed).toMatchObject({ status: "DRAFT", competition_id: COMP, theme_key: "christmas", published_at: null, provider: "stub", model: "stub-1" });
    expect(ed.content.league.titre).toBe("Titre IA");
    expect(ed.content.competition).toEqual({ id: COMP, label: "Christmas Cup" });
    expect(ed.content.primaryAction).toMatchObject({ kind: "predict", href: "/play" });
    expect(ed.generated_content).toEqual(ed.content);
    expect(db.night_journal_user_editions.map((r) => r.user_id).sort()).toEqual([U1, U2, U3].sort());
    expect(db.night_journal_user_editions[0]).toMatchObject({ edition_id: ed.id, generation_status: "AI" });
    expect(stub.seen).toMatchObject({ league: 1, personal: 1 });
    // Le paquet de faits stocké ne contient aucun pseudo : jetons seulement.
    const snapshot = JSON.stringify(ed.facts_snapshot);
    expect(snapshot).not.toMatch(/Anna|Bastien|Camille/);
    expect(snapshot).toContain(`{{u:${U1}}}`);
    // Les avertissements (pseudos remplacés par des jetons) sont gardés.
    expect(JSON.stringify(ed.warnings)).not.toMatch(/Anna|Bastien|Camille/);
    expect(ed.warnings.map((w: { code: string }) => w.code)).toContain("bonus_joueur_absent");
  });

  it("publie tout de suite si le réglage autoPublish est actif et qu'aucun avertissement ne bloque", async () => {
    const { db, deps } = setup({ settings: { autoPublish: true } });
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    expect(res).toMatchObject({ action: "generated", status: "PUBLISHED" });
    expect(editions(db)[0].published_at).toBe(new Date(NOW_MS).toISOString());
  });

  it("est idempotente : un second passage ne régénère rien (ni appel au rédacteur)", async () => {
    const { db, deps, stub } = setup();
    await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    const again = await generateNightJournal(RECAP_DATE, NOW_MS + 3_600_000, { deps });
    expect(again).toEqual({ action: "skipped", recapDate: RECAP_DATE, reason: "déjà générée" });
    expect(editions(db)).toHaveLength(1);
    expect(stub.seen.league).toBe(1);
  });

  it("ne génère rien si le Journal est désactivé, sans match, ou sans compétition active", async () => {
    const off = setup({ nightJournal: false });
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps: off.deps })).toMatchObject({ action: "skipped", reason: "Journal désactivé pour cette compétition" });
    expect(editions(off.db)).toHaveLength(0);

    const noMatch = setup();
    noMatch.db.matches = [];
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps: noMatch.deps })).toMatchObject({ action: "skipped", reason: "aucun match dans la fenêtre de la nuit" });
    expect(editions(noMatch.db)).toHaveLength(0);

    const none = setup();
    none.db.competitions = [];
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps: none.deps })).toMatchObject({ action: "skipped", reason: "aucune compétition active" });
  });

  it("édition bloquée : statut BLOCKED, jamais publiée, aucun appel au rédacteur", async () => {
    const { db, deps, stub } = setup({ settings: { autoPublish: true } });
    db.matches[0].status = "IN_PROGRESS"; // match non terminé = avertissement bloquant
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    expect(res).toMatchObject({ action: "generated", status: "BLOCKED" });
    expect(editions(db)[0]).toMatchObject({ status: "BLOCKED", published_at: null });
    expect(editions(db)[0].warnings.some((w: { code: string; bloquant: boolean }) => w.code === "match_non_termine" && w.bloquant)).toBe(true);
    expect(editions(db)[0].content.league.source).toBe("template"); // aperçu en gabarits pour l'admin
    expect(stub.seen).toMatchObject({ league: 0, personal: 0 });
    expect(db.night_journal_user_editions).toHaveLength(0);
  });

  it("une régénération crée la version 2, passe la 1 en SUPERSEDED et garde les verrous", async () => {
    const { db, deps, stub } = setup();
    await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    const v1 = editions(db)[0];
    // L'admin a verrouillé la première rubrique, ajouté un mot, masqué la dernière.
    const first = v1.content.league.sections[0];
    first.locked = true;
    first.texte = "Texte retouché";
    first.source = "manual";
    v1.content.league.motDeMathieu = "Bravo à tous";
    const last = v1.content.league.sections.at(-1);
    last.hidden = true;

    const res = await generateNightJournal(RECAP_DATE, NOW_MS + 60_000, { regenerate: true, deps });
    expect(res).toMatchObject({ action: "generated", version: 2, status: "DRAFT" });
    expect(editions(db).map((e) => [e.version, e.status])).toEqual([[1, "SUPERSEDED"], [2, "DRAFT"]]);
    expect(stub.seen.existing[1]?.sections[0].locked).toBe(true); // l'ancien article est transmis au rédacteur
    const v2 = editions(db)[1];
    expect(v2.content.league.sections[0]).toMatchObject({ locked: true, texte: "Texte retouché", source: "manual" });
    expect(v2.content.league.motDeMathieu).toBe("Bravo à tous");
    // Le drapeau « masquée » d'une rubrique non verrouillée est repris.
    expect(v2.content.league.sections.find((s: { categorie: string }) => s.categorie === last.categorie).hidden).toBe(true);
    // Une seule édition courante.
    expect(editions(db).filter((e) => !["SUPERSEDED", "ARCHIVED"].includes(e.status))).toHaveLength(1);
  });

  it("refuse de régénérer une édition publiée ou en cours de génération", async () => {
    const pub = setup({ settings: { autoPublish: true } });
    await generateNightJournal(RECAP_DATE, NOW_MS, { deps: pub.deps });
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { regenerate: true, deps: pub.deps })).toMatchObject({ action: "skipped", reason: expect.stringContaining("publiée") });

    const busy = setup();
    editions(busy.db).push({ id: "g1", competition_id: COMP, recap_date: RECAP_DATE, version: 1, status: "GENERATING", generation_started_at: new Date(NOW_MS - 60_000).toISOString(), content: null });
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps: busy.deps })).toMatchObject({ action: "skipped", reason: "génération en cours" });
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { regenerate: true, deps: busy.deps })).toMatchObject({ action: "skipped", reason: "génération en cours" });
  });

  it("reprend une génération périmée (fonction coupée) en version suivante", async () => {
    const { db, deps } = setup();
    editions(db).push({ id: "g1", competition_id: COMP, recap_date: RECAP_DATE, version: 1, status: "GENERATING", generation_started_at: new Date(NOW_MS - STALE_GENERATING_MS - 1000).toISOString(), content: null });
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    expect(res).toMatchObject({ action: "generated", version: 2 });
    expect(editions(db)[0].status).toBe("SUPERSEDED");
  });

  it("deux passages simultanés : un seul gagne la réservation", async () => {
    const { db, deps } = setup();
    const [a, b] = await Promise.all([generateNightJournal(RECAP_DATE, NOW_MS, { deps }), generateNightJournal(RECAP_DATE, NOW_MS, { deps })]);
    const results = [a.action, b.action].sort();
    expect(results).toEqual(["generated", "skipped"]);
    expect(editions(db)).toHaveLength(1);
  });

  it("ne lève jamais : une panne du rédacteur libère la nuit pour le prochain passage", async () => {
    const { db, deps } = setup();
    const broken: GenerateDeps = { ...deps, writer: () => ({ writeLeague: async () => { throw new Error("rédacteur en panne"); }, writePersonal: async () => { throw new Error("jamais appelé"); } }) };
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps: broken });
    expect(res).toMatchObject({ action: "failed", reason: expect.stringContaining("rédacteur en panne") });
    expect(editions(db)).toHaveLength(0); // ligne GENERATING supprimée : le cron suivant réessaie
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps })).toMatchObject({ action: "generated" });
  });

  it("échec d'une régénération : la ligne reste, BLOCKED, avec la raison (pas d'édition courante perdue)", async () => {
    const { db, deps } = setup();
    await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    const broken: GenerateDeps = { ...deps, writer: () => ({ writeLeague: async () => { throw new Error("panne"); }, writePersonal: async () => { throw new Error("x"); } }) };
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { regenerate: true, deps: broken });
    expect(res.action).toBe("failed");
    expect(editions(db).map((e) => e.status)).toEqual(["SUPERSEDED", "BLOCKED"]);
    expect(editions(db)[1].warnings[0]).toMatchObject({ code: "generation_echec", bloquant: true });
  });

  it("ne lève pas si la migration n'est pas poussée (erreur de lecture explicite)", async () => {
    const { client, deps } = setup();
    const original = client.from;
    client.from = ((t: string) => {
      const b = original(t);
      if (t === "competitions") b.then = (res: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "column competitions.night_journal does not exist" } }).then(res);
      return b;
    }) as never;
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    expect(res).toMatchObject({ action: "failed", reason: expect.stringContaining("migration 20261223100000") });
  });
});

describe("réglages et instantané", () => {
  it("parseNightJournalSettings : défauts prudents", () => {
    expect(parseNightJournalSettings(null)).toEqual({ autoPublish: false, maxFallbacks: 2, holdOnProvisional: true });
    expect(parseNightJournalSettings({ autoPublish: "oui", maxFallbacks: -1, holdOnProvisional: "non" })).toEqual({ autoPublish: false, maxFallbacks: 2, holdOnProvisional: true });
    expect(parseNightJournalSettings({ autoPublish: true, maxFallbacks: 0, holdOnProvisional: false })).toEqual({ autoPublish: true, maxFallbacks: 0, holdOnProvisional: false });
    expect(parseNightJournalSettings({ autoPublish: true })).toMatchObject({ autoPublish: true, maxFallbacks: 2 });
  });

  it("snapshotOf remplace chaque pseudo par un jeton", async () => {
    const { client } = setup();
    const { input } = await loadNightInput(client as unknown as SupabaseClient, { competition: { id: COMP, name: "Christmas Cup", themeKey: "christmas" }, recapDate: RECAP_DATE, nowMs: NOW_MS }, { getTeams: async () => TEAMS, loadUpcoming: upcomingStub as never });
    const snap = JSON.stringify(snapshotOf(buildNightJournalFacts(input)));
    expect(snap).not.toMatch(/Anna|Bastien|Camille/);
  });
});

describe("réservation (réplique de night_journal_reserve après revue)", () => {
  it("refuse d'écraser une édition publiée, même si la lecture TS l'avait ratée", async () => {
    const { db, client } = setup();
    editions(db).push({ id: "p1", competition_id: COMP, recap_date: RECAP_DATE, version: 1, status: "PUBLISHED", content: {} });
    const res = await client.rpc("night_journal_reserve", { p_competition: COMP, p_date: RECAP_DATE, p_replace_version: 1, p_generation: "g", p_theme: "christmas" });
    expect(res.data).toBeNull();
    expect(editions(db)).toHaveLength(1);
    expect(editions(db)[0].status).toBe("PUBLISHED");
  });

  it("remplace un brouillon et retombe sur le thème default si le thème est inconnu", async () => {
    const { db, client } = setup();
    editions(db).push({ id: "d1", competition_id: COMP, recap_date: RECAP_DATE, version: 1, status: "DRAFT", content: {} });
    const res = await client.rpc("night_journal_reserve", { p_competition: COMP, p_date: RECAP_DATE, p_replace_version: 1, p_generation: "g", p_theme: "inconnu" });
    expect(res.data).toBeTruthy();
    expect(editions(db).map((e) => [e.version, e.status, e.theme_key])).toEqual([[1, "SUPERSEDED", undefined], [2, "GENERATING", "default"]]);
  });
});

describe("règle de publication automatique (Lot 4)", () => {
  const settings = { autoPublish: true, maxFallbacks: 2, holdOnProvisional: true };
  const bonus = { code: "bonus_en_attente", bloquant: false, detail: "x" };

  it("decidePublication : brouillon par défaut, publication seulement sans blocage, bonus en attente ni trop de replis", () => {
    expect(decidePublication({ bloque: true, settings, warnings: [], fallbacks: 0 })).toEqual({ status: "BLOCKED", held: null });
    expect(decidePublication({ bloque: false, settings: { ...settings, autoPublish: false }, warnings: [], fallbacks: 0 })).toEqual({ status: "DRAFT", held: null });
    expect(decidePublication({ bloque: false, settings, warnings: [], fallbacks: 2 })).toEqual({ status: "PUBLISHED", held: null });
    expect(decidePublication({ bloque: false, settings, warnings: [], fallbacks: 3 }).status).toBe("DRAFT");
    expect(decidePublication({ bloque: false, settings, warnings: [bonus], fallbacks: 0 }).status).toBe("DRAFT");
    expect(decidePublication({ bloque: false, settings: { ...settings, holdOnProvisional: false }, warnings: [bonus], fallbacks: 0 }).status).toBe("PUBLISHED");
  });

  it("trop de textes de repli : l'édition reste en brouillon avec la raison dans les avertissements", async () => {
    const { db, deps } = setup({ settings: { autoPublish: true, maxFallbacks: 0 } }); // le rédacteur simulé compte 1 repli
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps });
    expect(res).toMatchObject({ action: "generated", status: "DRAFT" });
    expect(editions(db)[0].published_at).toBeNull();
    expect(editions(db)[0].warnings).toContainEqual(expect.objectContaining({ code: AUTO_PUBLISH_HELD, bloquant: false }));
  });

  it("bonus encore en attente : brouillon ; réglable pour publier quand même", async () => {
    const held = setup({ settings: { autoPublish: true } });
    held.db.bets[0].status = "VALIDATED"; // bonus de la nuit non calculé
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps: held.deps })).toMatchObject({ status: "DRAFT" });
    const free = setup({ settings: { autoPublish: true, holdOnProvisional: false } });
    free.db.bets[0].status = "VALIDATED";
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps: free.deps })).toMatchObject({ status: "PUBLISHED" });
  });

  it("isTransientlyBlocked : seulement si tous les blocages sont transitoires", () => {
    const w = (code: string, bloquant = true) => ({ code, bloquant, detail: "" });
    expect(isTransientlyBlocked([w("match_non_termine"), w("prono_non_calcule")])).toBe(true);
    expect(isTransientlyBlocked([w("match_non_termine"), w("doublon_edition")])).toBe(false);
    expect(isTransientlyBlocked([w("correction_admin", false)])).toBe(false);
    expect(isTransientlyBlocked(null)).toBe(false);
  });

  it("retryBlocked : une édition BLOCKED (nuit pas finie de calculer) est regénérée au passage suivant, sans lui le cron la laisse", async () => {
    const { db, deps } = setup({ settings: { autoPublish: true } });
    db.matches[0].status = "IN_PROGRESS";
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps })).toMatchObject({ status: "BLOCKED", version: 1 });
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps })).toMatchObject({ action: "skipped", reason: "déjà générée" });
    db.matches[0].status = "FINISHED"; // le calcul de la nuit est terminé
    const res = await generateNightJournal(RECAP_DATE, NOW_MS, { deps, retryBlocked: true });
    expect(res).toMatchObject({ action: "generated", version: 2, status: "PUBLISHED" });
    expect(editions(db).map((e) => e.status).sort()).toEqual(["PUBLISHED", "SUPERSEDED"]);
  });

  it("retryBlocked : un blocage non transitoire (ou une édition en brouillon) n'est jamais regénéré par le cron", async () => {
    const { db, deps } = setup();
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps })).toMatchObject({ status: "DRAFT" });
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps, retryBlocked: true })).toMatchObject({ action: "skipped" });
    editions(db)[0].status = "BLOCKED";
    editions(db)[0].warnings = [{ code: "doublon_edition", bloquant: true, detail: "" }];
    expect(await generateNightJournal(RECAP_DATE, NOW_MS, { deps, retryBlocked: true })).toMatchObject({ action: "skipped" });
  });
});
