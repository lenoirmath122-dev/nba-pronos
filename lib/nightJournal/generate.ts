import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceClient } from "@/lib/supabase/service";
import { makeToken } from "@/lib/weeklyPopup/tokens";
import { buildNightJournalFacts } from "./index";
import { composeContent, personalEdition, templateLeagueArticle, templatePersonalEditorial, tokenizeLabels } from "./compose";
import type { EditionStatus, JournalEditionContent, LeagueArticle, NightJournalWriter, PrimaryAction, ThemeKey, WriterLog } from "./content";
import { themeColors } from "@/lib/weeklyTheme/colors";
import { readWeekTheme } from "@/lib/weeklyTheme/read";
import { journalWeekEndDate } from "@/lib/weeklyTheme/week";
import { isThemeKey } from "./content";
import { loadEditorialMemory, loadNightInput, type LoadDeps } from "./load";
import { createNightJournalWriter } from "./writer";
import type { NightJournalFacts, NightWarning } from "./types";

// Journal de la nuit, Lot 1c : génération d'UNE édition (faits → rédacteur →
// composition → écriture). Idempotente par (compétition, jour) : la réservation
// est atomique (RPC night_journal_reserve + index unique partiel). Une
// régénération crée la version suivante et passe l'ancienne en SUPERSEDED.
// Ne lève JAMAIS vers l'appelant (le cron) : tout échec est rendu dans le résultat.

type Client = SupabaseClient;

const MIGRATION_HINT = "migration 20261223100000 poussée ?";
/** Une ligne GENERATING plus vieille est considérée abandonnée (fonction coupée). */
export const STALE_GENERATING_MS = 10 * 60_000;
/** Délai d'un appel au modèle : 1 appel ligue + ~3 appels « Ma nuit » doivent tenir dans maxDuration (300 s). */
const WRITER_TIMEOUT_MS = 45_000;

export type NightJournalSettings = {
  /** Publier tout de suite une édition sans avertissement bloquant (défaut : non, brouillon). */
  autoPublish: boolean;
  /** Publication automatique : au-delà de ce nombre de textes de repli (gabarits à la place de l'IA), l'édition reste en brouillon. */
  maxFallbacks: number;
  /** Publication automatique : un bonus encore en attente de validation (résultat provisoire) garde l'édition en brouillon. */
  holdOnProvisional: boolean;
};

export const DEFAULT_MAX_FALLBACKS = 2;

/** Réglages `competitions.night_journal_settings` ; valeurs inconnues ou absentes = défauts prudents. */
export function parseNightJournalSettings(raw: unknown): NightJournalSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const max = o.maxFallbacks;
  return {
    autoPublish: o.autoPublish === true,
    maxFallbacks: typeof max === "number" && Number.isInteger(max) && max >= 0 ? max : DEFAULT_MAX_FALLBACKS,
    holdOnProvisional: o.holdOnProvisional !== false,
  };
}

/** Code d'avertissement non bloquant ajouté quand la publication automatique est retenue. */
export const AUTO_PUBLISH_HELD = "publication_auto_retenue";

/**
 * Statut d'une édition qui vient d'être générée. Pur. Brouillon par défaut ;
 * PUBLISHED seulement si `autoPublish` ET aucun avertissement bloquant ET
 * (si `holdOnProvisional`) aucun bonus en attente ET pas plus de `maxFallbacks`
 * textes de repli. Un brouillon retenu porte la raison dans `held`.
 */
export function decidePublication(input: {
  bloque: boolean;
  settings: NightJournalSettings;
  warnings: NightWarning[];
  fallbacks: number;
}): { status: EditionStatus; held: string | null } {
  const { bloque, settings, warnings, fallbacks } = input;
  if (bloque) return { status: "BLOCKED", held: null };
  if (!settings.autoPublish) return { status: "DRAFT", held: null };
  if (settings.holdOnProvisional && warnings.some((w) => w.code === "bonus_en_attente")) {
    return { status: "DRAFT", held: "bonus encore en attente de validation (résultat provisoire)" };
  }
  if (fallbacks > settings.maxFallbacks) {
    return { status: "DRAFT", held: `${fallbacks} textes de repli (maximum ${settings.maxFallbacks})` };
  }
  return { status: "PUBLISHED", held: null };
}

/** Avertissements bloquants qui peuvent disparaître d'eux-mêmes (calcul de la nuit pas terminé, échec technique). */
const TRANSIENT_BLOCK_CODES = new Set(["match_non_termine", "prono_non_calcule", "ecart_total", "generation_echec"]);

/** Une édition BLOCKED est regénérée automatiquement seulement si TOUS ses blocages sont transitoires. */
export function isTransientlyBlocked(warnings: NightWarning[] | null | undefined): boolean {
  const blocking = (warnings ?? []).filter((w) => w.bloquant);
  return blocking.length > 0 && blocking.every((w) => TRANSIENT_BLOCK_CODES.has(w.code));
}

export type GenerateResult =
  | { action: "generated"; editionId: string; version: number; status: EditionStatus; recapDate: string; fallbacks: number; costUsd: number }
  | { action: "skipped"; recapDate: string; reason: string }
  | { action: "failed"; recapDate: string; reason: string };

export type GenerateDeps = {
  client?: Client;
  writer?: (existingLeague: LeagueArticle | null) => NightJournalWriter;
  load?: LoadDeps;
  newId?: () => string;
};

type CompetitionRow = { id: string; name: string; theme_key: string; night_journal: boolean; night_journal_settings: unknown };
type ExistingRow = {
  id: string;
  version: number;
  status: string;
  generation_started_at: string | null;
  content: JournalEditionContent | null;
  warnings: NightWarning[] | null;
};

const fail = (recapDate: string, reason: string): GenerateResult => ({ action: "failed", recapDate, reason });
const skip = (recapDate: string, reason: string): GenerateResult => ({ action: "skipped", recapDate, reason });

/** Action principale : première passe du cron (`regenerate` faux) ou régénération admin (Lot 3). */
export async function generateNightJournal(
  recapDate: string,
  nowMs: number,
  options: { regenerate?: boolean; /** Cron : regénérer une édition BLOCKED pour une raison transitoire (nuit pas finie de calculer). */ retryBlocked?: boolean; deps?: GenerateDeps } = {},
): Promise<GenerateResult> {
  try {
    return await run(recapDate, nowMs, options.regenerate === true, options.retryBlocked === true, options.deps ?? {});
  } catch (error) {
    return fail(recapDate, `${error instanceof Error ? error.message : "erreur inconnue"} (${MIGRATION_HINT})`);
  }
}

async function run(recapDate: string, nowMs: number, regenerate: boolean, retryBlocked: boolean, deps: GenerateDeps): Promise<GenerateResult> {
  const supabase = deps.client ?? getServiceClient();

  const { data: comp, error: compError } = await supabase
    .from("competitions")
    .select("id, name, theme_key, night_journal, night_journal_settings")
    .eq("status", "ACTIVE")
    .maybeSingle<CompetitionRow>();
  if (compError) return fail(recapDate, `lecture de la compétition : ${compError.message} (${MIGRATION_HINT})`);
  if (!comp) return skip(recapDate, "aucune compétition active");
  if (!comp.night_journal) return skip(recapDate, "Journal désactivé pour cette compétition");
  const settings = parseNightJournalSettings(comp.night_journal_settings);
  const themeKey: ThemeKey = isThemeKey(comp.theme_key) ? comp.theme_key : "default";

  // Édition courante du jour (jamais SUPERSEDED / ARCHIVED).
  const { data: existingRows, error: existingError } = await supabase
    .from("night_journal_editions")
    .select("id, version, status, generation_started_at, content, warnings")
    .eq("competition_id", comp.id)
    .eq("recap_date", recapDate)
    .not("status", "in", "(SUPERSEDED,ARCHIVED)");
  if (existingError) return fail(recapDate, `lecture des éditions : ${existingError.message} (${MIGRATION_HINT})`);
  const existing = ((existingRows ?? []) as ExistingRow[])[0] ?? null;

  let replaceVersion: number | null = null;
  if (existing) {
    const stale =
      existing.status === "GENERATING" &&
      (existing.generation_started_at === null || nowMs - Date.parse(existing.generation_started_at) > STALE_GENERATING_MS);
    if (stale) replaceVersion = existing.version;
    else if (!regenerate && retryBlocked && existing.status === "BLOCKED" && isTransientlyBlocked(existing.warnings)) replaceVersion = existing.version;
    else if (!regenerate) return skip(recapDate, existing.status === "GENERATING" ? "génération en cours" : "déjà générée");
    else if (existing.status === "GENERATING") return skip(recapDate, "génération en cours");
    else if (existing.status === "PUBLISHED") return skip(recapDate, "édition publiée : la retirer avant de régénérer");
    else replaceVersion = existing.version;
  }

  // Lectures (aucune écriture) : pas d'édition pour une nuit sans match.
  const { input } = await loadNightInput(
    supabase,
    { competition: { id: comp.id, name: comp.name, themeKey }, recapDate, nowMs, existingEditionForDate: false },
    deps.load,
  );
  if (input.matches.length === 0) return skip(recapDate, "aucun match dans la fenêtre de la nuit");
  const memory = await loadEditorialMemory(supabase, comp.id, recapDate);

  // Réservation atomique : null = un autre passage a pris la place.
  const generationId = (deps.newId ?? randomUUID)();
  const { data: reserved, error: reserveError } = await supabase.rpc("night_journal_reserve", {
    p_competition: comp.id,
    p_date: recapDate,
    p_replace_version: replaceVersion,
    p_generation: generationId,
    p_theme: themeKey,
  });
  if (reserveError) return fail(recapDate, `réservation : ${reserveError.message} (${MIGRATION_HINT})`);
  if (!reserved) return skip(recapDate, "réservée par un autre passage");
  const editionId = String(reserved);
  const replaced = replaceVersion !== null;
  const version = (replaceVersion ?? (existing?.version ?? 0)) + 1;

  try {
    const facts = buildNightJournalFacts(input, memory.selection);
    const existingLeague = replaced ? (existing?.content?.league ?? null) : null;
    const writer = deps.writer
      ? deps.writer(existingLeague)
      : createNightJournalWriter({ existingLeague, timeoutMs: WRITER_TIMEOUT_MS });

    const write = await writeEdition({ facts, input, writer, memory: memory.editorial, existingLeague, competitionId: comp.id });
    // Nom et couleurs de la semaine figés dans l'édition : une semaine modifiée
    // ensuite ne réécrit pas les Journaux déjà sortis.
    const week = await readWeekTheme(supabase, comp.id, journalWeekEndDate(recapDate));
    if (week) {
      write.content = {
        ...write.content,
        week: { name: week.name, colors: week.teams.flatMap((t) => themeColors(t.abbreviation)?.solid ?? []) },
      };
    }
    const warnings = [...facts.avertissements, ...write.warnings].map((w) => ({ ...w, detail: tokenizeLabels(w.detail, facts) }));
    const { status, held } = decidePublication({ bloque: facts.bloque, settings, warnings, fallbacks: write.log?.fallbacks ?? 0 });
    if (held) warnings.push({ code: AUTO_PUBLISH_HELD, bloquant: false, detail: held });

    // « Ma nuit » d'abord : une édition publiée a toujours ses éditions perso.
    if (write.personals.length) {
      const rows = write.personals.map((p) => ({
        edition_id: editionId,
        user_id: p.edition.userId,
        scenario_key: p.edition.scenario,
        generation_status: p.edition.editorial.source === "ai" ? "AI" : "TEMPLATE",
        content: p.edition,
        model: write.log?.model ?? null,
        prompt_version: write.log?.promptVersion ?? null,
      }));
      const { error } = await supabase.from("night_journal_user_editions").upsert(rows, { onConflict: "edition_id,user_id" });
      if (error) throw new Error(`écriture de « Ma nuit » : ${error.message}`);
    }

    const nowIso = new Date(nowMs).toISOString();
    const { data: updated, error: updateError } = await supabase
      .from("night_journal_editions")
      .update({
        status,
        theme_key: themeKey,
        facts_snapshot: snapshotOf(facts),
        generated_content: write.content,
        content: write.content,
        warnings,
        attempts: write.attempts,
        featured_user_ids: [...new Set(write.content.league.sections.flatMap((s) => s.featuredUserIds))],
        provider: write.log?.provider ?? null,
        model: write.log?.model ?? null,
        prompt_version: write.log?.promptVersion ?? null,
        published_at: status === "PUBLISHED" ? nowIso : null,
      })
      .eq("id", editionId)
      .eq("generation_id", generationId)
      .eq("status", "GENERATING")
      .select("id");
    if (updateError) throw new Error(`écriture de l'édition : ${updateError.message}`);
    if (!updated || updated.length === 0) return skip(recapDate, "réservation perdue pendant la génération");

    return { action: "generated", editionId, version, status, recapDate, fallbacks: write.log?.fallbacks ?? 0, costUsd: write.log?.costUsd ?? 0 };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "erreur inconnue";
    await abandon(supabase, editionId, generationId, replaced, reason);
    return fail(recapDate, reason);
  }
}

/**
 * Échec après réservation. Nouvelle nuit : la ligne est supprimée, le prochain
 * passage du cron réessaie. Régénération : l'ancienne version est déjà SUPERSEDED,
 * la ligne reste (BLOCKED + avertissement) pour qu'il y ait toujours une édition courante.
 */
async function abandon(supabase: Client, editionId: string, generationId: string, replaced: boolean, reason: string): Promise<void> {
  try {
    if (replaced) {
      await supabase
        .from("night_journal_editions")
        .update({ status: "BLOCKED", warnings: [{ code: "generation_echec", bloquant: true, detail: reason }] satisfies NightWarning[] })
        .eq("id", editionId)
        .eq("generation_id", generationId)
        .eq("status", "GENERATING");
    } else {
      await supabase.from("night_journal_editions").delete().eq("id", editionId).eq("generation_id", generationId).eq("status", "GENERATING");
    }
  } catch {
    // Le nettoyage échoue : la ligne GENERATING sera reprise comme périmée au bout de 10 min.
  }
}

type Written = {
  content: JournalEditionContent;
  personals: { edition: ReturnType<typeof personalEdition> }[];
  warnings: NightWarning[];
  attempts: { league: WriterLog; personal: WriterLog } | null;
  /** Journal du rédacteur de la ligue (modèle, version du prompt, coût cumulé). */
  log: (WriterLog & { costUsd: number; fallbacks: number }) | null;
};

async function writeEdition(args: {
  facts: NightJournalFacts;
  input: Parameters<typeof composeContent>[0]["input"];
  writer: NightJournalWriter;
  memory: Parameters<NightJournalWriter["writeLeague"]>[1];
  existingLeague: LeagueArticle | null;
  competitionId: string;
}): Promise<Written> {
  const { facts, input, writer, memory, existingLeague, competitionId } = args;
  const primaryAction = primaryActionOf(facts);

  // Édition bloquée : pas d'appel au modèle, article en gabarits pour l'aperçu de l'admin.
  if (facts.bloque) {
    const content = composeContent({ input, facts, competitionId, article: templateLeagueArticle(facts), primaryAction });
    return { content, personals: [], warnings: [], attempts: null, log: null };
  }

  const league = await writer.writeLeague(facts, memory);
  const ids = Object.keys(facts.joueurs);
  const personal = await writer.writePersonal(facts, ids, memory);
  const article = keepHidden(league.article, existingLeague);
  const content = composeContent({ input, facts, competitionId, article, primaryAction });
  const personals = ids.map((id) => ({ edition: personalEdition(facts, id, personal.editions[id] ?? templatePersonalEditorial(facts, id)) }));
  const log = {
    ...league.log,
    calls: league.log.calls + personal.log.calls,
    inputTokens: league.log.inputTokens + personal.log.inputTokens,
    outputTokens: league.log.outputTokens + personal.log.outputTokens,
    costUsd: league.log.costUsd + personal.log.costUsd,
    fallbacks: league.log.fallbacks + personal.log.fallbacks,
    latencyMs: league.log.latencyMs + personal.log.latencyMs,
  };
  return { content, personals, warnings: [...league.log.warnings, ...personal.log.warnings], attempts: { league: league.log, personal: personal.log }, log };
}

/** Le drapeau `hidden` des rubriques NON verrouillées n'est pas repris par le rédacteur : on le conserve ici. */
function keepHidden(article: LeagueArticle, existing: LeagueArticle | null): LeagueArticle {
  if (!existing) return article;
  const hiddenBefore = new Map(existing.sections.map((s) => [s.categorie, s.hidden]));
  return { ...article, sections: article.sections.map((s) => (s.locked ? s : { ...s, hidden: hiddenBefore.get(s.categorie) ?? s.hidden })) };
}

function primaryActionOf(facts: NightJournalFacts): PrimaryAction {
  return facts.collectif.prochainMatch
    ? { kind: "predict", label: "Pronostiquer le prochain match", href: "/play" }
    : { kind: "leaderboard", label: "Voir le classement", href: "/leaderboard" };
}

/** Paquet de faits stocké pour l'audit : pseudos remplacés par des jetons (purge à la suppression d'un compte). */
export function snapshotOf(facts: NightJournalFacts): unknown {
  const joueurs = Object.fromEntries(Object.entries(facts.joueurs).map(([id, p]) => [id, { ...p, label: makeToken(id) }]));
  return JSON.parse(
    JSON.stringify({
      ...facts,
      joueurs,
      avertissements: facts.avertissements.map((w) => ({ ...w, detail: tokenizeLabels(w.detail, facts) })),
      bilan: { ...facts.bilan, podium: facts.bilan.podium.map((p) => ({ ...p, label: p.joueur ? makeToken(p.joueur) : p.label })) },
    }),
  );
}
