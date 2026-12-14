// Tirage du Match du jour (DAILY_MATCH), partagé par scripts/daily-match-draw.mjs,
// la route /api/daily-match/draw et les tests. Aucun import d'exécution — Node
// charge ce fichier tel quel (comme lib/dates/paris.ts), sans bundler : tout
// ce qui a un effet de bord (Supabase, API Highlightly, horloge) est injecté
// dans runDailyDraw via `deps`.
//
// Tirage aléatoire pur (cadrage §8.3) mais REPRODUCTIBLE : la graine de run
// est journalisée, et la graine d'un jour dépend du jour — rejouer un jour
// seul donne le même résultat que dans un lot, tant que le calendrier de
// l'API n'a pas changé.

// Christmas Cup (décision du 14/12/2026) : du jeudi 17 au vendredi 25/12/2026,
// un match par soir choisi à la main du 17 au 23, puis TOUS les matchs du 25.
// Les dates sont en dur par compétition (dette notée dans GAPS_OUVERTS.md) :
// à remplacer ici (et dans lib/dates/paris.ts) pour une prochaine édition.
export const DAILY_MATCH_FIRST_DAY = "2026-12-17";
export const DAILY_MATCH_LAST_DAY = "2026-12-25";
export const MAX_DRAW_DAYS = 10;
// Jours sans match NBA connu (le 24/12 : veille de Noël) : aucun tirage, jamais
// d'alerte « match manquant ». Un tirage manuel reste possible.
export const DAILY_MATCH_OFF_DAYS: readonly string[] = ["2026-12-24"];
// Tirage automatique (cron) : DÉSACTIVÉ pour la Christmas Cup. Les affiches
// sont choisies à la main (picks / match=<id>, all=1 le 25) ; un tirage au
// sort du cron écraserait ce choix s'il passait avant. Une date après
// LAST_DAY rend cronDrawDays() vide (la route répond « skipped », en 2xx).
// Pour réactiver le tirage au sort : mettre ici le premier jour du cron.
export const DAILY_MATCH_CRON_START = "2026-12-26";
export const DRAW_AHEAD_DAYS = 9;
export const CRON_MIN_REMAINING = 50;

import type { SupabaseClient } from "@supabase/supabase-js";

const NY_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

export type DrawMatch = {
  id: number;
  date: string; // ISO UTC
  statusDescription: string;
  homeRef: string; // id Highlightly de l'équipe
  awayRef: string;
};

export type Candidate = DrawMatch & { homeTeamId: string; awayTeamId: string };

/** cyrb53 : hash de chaîne -> entier 53 bits (suffisant pour amorcer le PRNG). */
export function hashSeed(seed: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** mulberry32 amorcé par hashSeed(seed) : suite pseudo-aléatoire dans [0, 1). */
export function makeRng(seed: string): () => number {
  let a = hashSeed(seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function daySeed(runSeed: string, day: string): string {
  return `${runSeed}:${day}`;
}

export function nyDayOf(isoDate: string): string {
  return NY_DATE_FORMATTER.format(new Date(isoDate));
}

export type FilterContext = {
  day: string; // jour NY visé, YYYY-MM-DD
  teamIdByRef: Map<string, string>; // 30 franchises mappées
  mappedMatchRefs: Set<string>; // ids Highlightly déjà dans entity_mappings
  isScheduled: (statusDescription: string) => boolean; // injecté (vit dans lib/nba/client.ts)
};

/** Candidats du jour, triés par id croissant (l'ordre de l'API n'est pas garanti). */
export function filterCandidates(raw: DrawMatch[], ctx: FilterContext): Candidate[] {
  const seen = new Set<number>();
  const out: Candidate[] = [];
  for (const m of raw) {
    if (seen.has(m.id)) continue;
    const homeTeamId = ctx.teamIdByRef.get(m.homeRef);
    const awayTeamId = ctx.teamIdByRef.get(m.awayRef);
    if (!homeTeamId || !awayTeamId || homeTeamId === awayTeamId) continue;
    if (!ctx.isScheduled(m.statusDescription)) continue;
    if (nyDayOf(m.date) !== ctx.day) continue;
    if (ctx.mappedMatchRefs.has(String(m.id))) continue;
    seen.add(m.id);
    out.push({ ...m, homeTeamId, awayTeamId });
  }
  return out.sort((a, b) => a.id - b.id);
}

export function pickCandidate(candidates: Candidate[], seed: string): { index: number; candidate: Candidate } | null {
  if (candidates.length === 0) return null;
  const index = Math.floor(makeRng(seed)() * candidates.length);
  return { index, candidate: candidates[index] };
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Jours YYYY-MM-DD de `from` à `to` inclus. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Erreurs de validation d'un lot (liste vide = valide). `isPublished` : jours
 *  déjà publiés, qu'on ne tire plus (un joueur a pu les voir). */
export function validateRange(from: string, to: string, isPublished: (day: string) => boolean): string[] {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from) || !re.test(to)) return ["--from et --to doivent être au format YYYY-MM-DD."];
  const errors: string[] = [];
  if (from > to) errors.push("--from doit être <= --to.");
  if (from < DAILY_MATCH_FIRST_DAY) errors.push(`--from avant le premier jour de la compétition (${DAILY_MATCH_FIRST_DAY}).`);
  if (to > DAILY_MATCH_LAST_DAY) errors.push(`--to après le dernier jour de la compétition (${DAILY_MATCH_LAST_DAY}).`);
  if (errors.length > 0) return errors;
  const days = daysBetween(from, to);
  if (days.length > MAX_DRAW_DAYS) errors.push(`${days.length} jours demandés, maximum ${MAX_DRAW_DAYS} par lot (quota API).`);
  const published = days.filter(isPublished);
  if (published.length > 0) errors.push(`Jours déjà publiés, non tirables : ${published.join(", ")}.`);
  return errors;
}

/** Validation d'un lot manuel (route). Avec `override`, on ignore les bornes de
 *  la compétition et le contrôle « publié » (test sur un jour déjà publié) ;
 *  format, ordre et taille du lot restent contrôlés. */
export function validateManualRange(
  from: string,
  to: string,
  opts: { override: boolean; isPublished: (day: string) => boolean }
): string[] {
  if (!opts.override) return validateRange(from, to, opts.isPublished);
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from) || !re.test(to)) return ["from et to doivent être au format YYYY-MM-DD."];
  if (from > to) return ["from doit être <= to."];
  const n = daysBetween(from, to).length;
  return n > MAX_DRAW_DAYS ? [`${n} jours demandés, maximum ${MAX_DRAW_DAYS} par lot (quota API).`] : [];
}

/** Jours à tirer par le cron, d'après la DATE PARIS du moment (la date NY du
 *  moment, encore D-1 tôt le matin, ne convient pas). Rien avant
 *  DAILY_MATCH_CRON_START ni après LAST_DAY, et jamais les jours sans match
 *  NBA (DAILY_MATCH_OFF_DAYS). Les jours déjà publiés mais encore
 *  sans match (calendrier vide au tirage précédent) restent tirables ; un jour
 *  déjà tiré est sauté par runDailyDraw, sans appel API. */
export function cronDrawDays(todayParis: string): string[] {
  if (todayParis < DAILY_MATCH_CRON_START || todayParis > DAILY_MATCH_LAST_DAY) return [];
  return daysBetween(todayParis, addDays(todayParis, DRAW_AHEAD_DAYS - 1)).filter(
    (day) => day >= DAILY_MATCH_FIRST_DAY && day <= DAILY_MATCH_LAST_DAY && !DAILY_MATCH_OFF_DAYS.includes(day)
  );
}

export type DrawApiMatch = {
  id: number;
  date: string;
  state: { description: string };
  homeTeam: { id: number | string };
  awayTeam: { id: number | string };
};

export type DrawDeps = {
  supabase: SupabaseClient;
  fetchDay: (day: string) => Promise<{ data: DrawApiMatch[]; requestsRemaining: number | null }>;
  isScheduled: (statusDescription: string) => boolean;
  toSlot: (day: string) => number;
  publishAt: (day: string) => string;
  log: (message: string) => void;
};

export type DrawOptions = {
  days: string[];
  dryRun: boolean;
  runSeed: string;
  minRemaining: number;
  source: "script" | "cron" | "manual";
  /** Affiche imposée : jour NY -> id Highlightly du match à retenir. Un id
   *  absent des candidats du jour est une ERREUR (jamais de repli au hasard). */
  picks?: Record<string, string>;
  /** Jours pour lesquels on retient TOUS les matchs du calendrier (Noël). */
  allDays?: string[];
};

export type DrawResult = {
  runSeed: string;
  drawn: string[];
  skipped: string[];
  empty: string[];
  stoppedOnQuota: boolean;
  /** Nombre de matchs retenus par jour tiré. */
  matchCounts: Record<string, number>;
};

/** Lit `2026-12-17:123,2026-12-18:456` (jour NY : id Highlightly). */
export function parsePicks(raw: string): { picks: Record<string, string>; errors: string[] } {
  const picks: Record<string, string> = {};
  const errors: string[] = [];
  for (const part of raw.split(",").map((x) => x.trim()).filter(Boolean)) {
    const m = /^(\d{4}-\d{2}-\d{2}):(\d+)$/.exec(part);
    if (!m) {
      errors.push(`Affiche invalide « ${part} » (attendu AAAA-MM-JJ:id).`);
      continue;
    }
    if (picks[m[1]]) errors.push(`Jour ${m[1]} imposé deux fois.`);
    picks[m[1]] = m[2];
  }
  return { picks, errors };
}

/** Contrôle des affiches imposées / jours « tous les matchs » par rapport aux
 *  jours du lot (liste vide = valide). */
export function validateSelection(days: string[], picks: Record<string, string>, allDays: string[]): string[] {
  const errors: string[] = [];
  for (const day of [...Object.keys(picks), ...allDays]) {
    if (!days.includes(day)) errors.push(`Le jour ${day} (affiche imposée / tous les matchs) n'est pas dans le lot tiré.`);
  }
  for (const day of allDays) {
    if (picks[day]) errors.push(`Le jour ${day} ne peut pas cumuler une affiche imposée et « tous les matchs ».`);
  }
  return errors;
}

type DayPlan = {
  day: string;
  slot: number;
  seriesId: string | undefined;
  selected: Candidate[];
  candidates: Candidate[];
  pickedIndex: number;
  forced: boolean;
  requestsRemaining: number | null;
};

/** Affiche imposée absente du calendrier du jour (erreur de saisie, 400 côté route). */
export class PickNotFoundError extends Error {}

function must<T>({ data, error }: { data: T; error: { message: string } | null }, what: string): T {
  if (error) throw new Error(`${what} : ${error.message}`);
  return data;
}

/** Orchestration du tirage : compétition ACTIVE DAILY_MATCH, puis par jour 1 appel
 *  API, tirage, écriture série -> match -> mapping -> audit. Idempotent. */
export async function runDailyDraw(deps: DrawDeps, opts: DrawOptions): Promise<DrawResult> {
  const { supabase, log } = deps;
  const competition = must(
    await supabase.from("competitions").select("id, name, type").eq("status", "ACTIVE").maybeSingle(),
    "Compétition active"
  ) as { id: string; name: string; type: string } | null;
  if (!competition) throw new Error("Aucune compétition ACTIVE.");
  if (competition.type !== "DAILY_MATCH") {
    throw new Error(`La compétition active "${competition.name}" est de type ${competition.type}, pas DAILY_MATCH.`);
  }

  const teamMaps = must(
    await supabase.from("entity_mappings").select("internal_id, source_ref").eq("entity_type", "TEAM").eq("source_type", "HIGHLIGHTLY"),
    "Mappings équipes"
  ) as { internal_id: string; source_ref: string }[];
  const teamIdByRef = new Map(teamMaps.map((r) => [r.source_ref, r.internal_id]));
  const matchMaps = must(
    await supabase.from("entity_mappings").select("source_ref").eq("entity_type", "MATCH").eq("source_type", "HIGHLIGHTLY"),
    "Mappings matchs"
  ) as { source_ref: string }[];
  const mappedMatchRefs = new Set(matchMaps.map((r) => r.source_ref));

  const existingSeries = must(
    await supabase.from("series").select("id, slot_index").eq("competition_id", competition.id).eq("round", "DAILY"),
    "Séries existantes"
  ) as { id: string; slot_index: number }[];
  const seriesBySlot = new Map(existingSeries.map((s) => [s.slot_index, s.id]));

  const result: DrawResult = { runSeed: opts.runSeed, drawn: [], skipped: [], empty: [], stoppedOnQuota: false, matchCounts: {} };
  const picks = opts.picks ?? {};
  const allDays = opts.allDays ?? [];
  const selectionErrors = validateSelection(opts.days, picks, allDays);
  if (selectionErrors.length > 0) throw new Error(selectionErrors.join(" "));

  // Phase 1 : choix de tous les jours, SANS écriture. Une affiche imposée
  // introuvable lève une erreur ici, avant que rien ne soit écrit.
  const plans: DayPlan[] = [];
  for (const day of opts.days) {
    const slot = deps.toSlot(day);
    const seriesId = seriesBySlot.get(slot);
    if (seriesId) {
      const { count } = await supabase.from("matches").select("id", { count: "exact", head: true }).eq("series_id", seriesId);
      if ((count ?? 0) > 0) {
        log(`${day} : déjà tiré, sauté.`);
        result.skipped.push(day);
        continue;
      }
      // Série sans match (run interrompu) : on la réutilise plus bas.
    }

    const { data: apiMatches, requestsRemaining } = await deps.fetchDay(day);
    const candidates = filterCandidates(
      apiMatches.map((m) => ({
        id: m.id,
        date: m.date,
        statusDescription: m.state.description,
        homeRef: String(m.homeTeam.id),
        awayRef: String(m.awayTeam.id),
      })),
      { day, teamIdByRef, mappedMatchRefs, isScheduled: deps.isScheduled }
    );

    if (allDays.includes(day)) {
      // Tous les matchs du jour, dans l'ordre du coup d'envoi (game_number 1..N).
      const selected = [...candidates].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.id - b.id);
      if (selected.length === 0) {
        log(`${day} : aucun match candidat (calendrier vide ou pas encore publié), sauté.`);
        result.empty.push(day);
      } else {
        log(`${day} : tous les matchs (${selected.length}) -> ${selected.map((c) => `#${c.id} ${c.homeRef} vs ${c.awayRef} ${c.date}`).join(" ; ")}`);
        plans.push({ day, slot, seriesId, selected, candidates, pickedIndex: -1, forced: true, requestsRemaining });
        selected.forEach((c) => mappedMatchRefs.add(String(c.id)));
      }
    } else if (picks[day]) {
      const index = candidates.findIndex((c) => String(c.id) === picks[day]);
      if (index < 0) {
        throw new PickNotFoundError(
          `${day} : le match Highlightly #${picks[day]} n'est pas dans le calendrier du jour ` +
            `(candidats : ${candidates.map((c) => c.id).join(", ") || "aucun"}). Rien n'a été écrit.`
        );
      }
      const c = candidates[index];
      log(`${day} : affiche imposée ${index + 1}/${candidates.length} -> match Highlightly #${c.id} (${c.homeRef} vs ${c.awayRef}), ${c.date}, publié le ${deps.publishAt(day)}`);
      plans.push({ day, slot, seriesId, selected: [c], candidates, pickedIndex: index, forced: true, requestsRemaining });
      mappedMatchRefs.add(String(c.id));
    } else {
      const picked = pickCandidate(candidates, daySeed(opts.runSeed, day));
      if (!picked) {
        log(`${day} : aucun match candidat (calendrier vide ou pas encore publié), sauté.`);
        result.empty.push(day);
      } else {
        const c = picked.candidate;
        log(
          `${day} : ${picked.index + 1}/${candidates.length} -> match Highlightly #${c.id} (${c.homeRef} vs ${c.awayRef}), ` +
            `${c.date}, publié le ${deps.publishAt(day)}`
        );
        plans.push({ day, slot, seriesId, selected: [c], candidates, pickedIndex: picked.index, forced: false, requestsRemaining });
        mappedMatchRefs.add(String(c.id));
      }
    }

    if (requestsRemaining != null && requestsRemaining < opts.minRemaining) {
      log(`Quota API restant : ${requestsRemaining} (< ${opts.minRemaining}). Arrêt du lot après ${day}.`);
      result.stoppedOnQuota = true;
      break;
    }
  }

  // Phase 2 : écriture.
  for (const plan of plans) {
    if (!opts.dryRun) await writeDraw(deps, opts, { competitionId: competition.id, plan });
    result.drawn.push(plan.day);
    result.matchCounts[plan.day] = plan.selected.length;
  }
  return result;
}

async function writeDraw(
  deps: DrawDeps,
  opts: DrawOptions,
  args: { competitionId: string; plan: DayPlan }
): Promise<void> {
  const { supabase } = deps;
  const { competitionId, plan } = args;
  const { day, slot, selected } = plan;
  const multi = selected.length > 1;

  let sid = plan.seriesId;
  if (!sid) {
    const first = selected[0];
    const created = must(
      await supabase
        .from("series")
        .insert({
          competition_id: competitionId,
          round: "DAILY",
          conference: null,
          slot_index: slot,
          // Plusieurs matchs dans la série : pas d'affiche unique, équipes vides.
          team1_id: multi ? null : first.homeTeamId,
          team2_id: multi ? null : first.awayTeamId,
        })
        .select("id")
        .single(),
      `Création série ${day}`
    ) as { id: string };
    sid = created.id;
  }

  const matchIds: string[] = [];
  for (const [i, c] of selected.entries()) {
    const match = must(
      await supabase
        .from("matches")
        .insert({
          competition_id: competitionId,
          series_id: sid,
          game_number: i + 1,
          scheduled_at: c.date,
          status: "SCHEDULED",
          home_team_id: c.homeTeamId,
          away_team_id: c.awayTeamId,
        })
        .select("id")
        .single(),
      `Création match ${day} #${c.id}`
    ) as { id: string };

    // Série réutilisée à un seul match : équipes mises à jour APRÈS
    // l'insertion du match, pour qu'une course entre deux exécutions (unique
    // series_id + game_number) n'écrase pas les équipes de la série du match
    // gagnant. Série à plusieurs matchs : team1/team2 ne sont jamais touchées.
    if (plan.seriesId && !multi) {
      must(await supabase.from("series").update({ team1_id: c.homeTeamId, team2_id: c.awayTeamId }).eq("id", sid), `Série ${day}`);
    }

    // Un match sans mapping ne serait jamais synchronisé (ni horaire ni score) :
    // en cas d'échec on le supprime plutôt que de le laisser orphelin.
    const { error: mappingError } = await supabase.from("entity_mappings").insert({
      entity_type: "MATCH",
      internal_id: match.id,
      source_type: "HIGHLIGHTLY",
      source_ref: String(c.id),
      status: "CONFIRMED",
      confirmed_at: new Date().toISOString(),
    });
    if (mappingError) {
      await supabase.from("matches").delete().eq("id", match.id);
      // Jour à plusieurs matchs : on retire aussi ceux déjà écrits, sinon le
      // jour serait « déjà tiré » avec un calendrier incomplet.
      if (matchIds.length > 0) {
        await supabase.from("entity_mappings").delete().eq("entity_type", "MATCH").in("internal_id", matchIds);
        await supabase.from("matches").delete().in("id", matchIds);
      }
      throw new Error(`entity_mappings ${day} : ${mappingError.message} (match supprimé, relancer le jour).`);
    }
    matchIds.push(match.id);
  }

  // NB : volontairement PAS de recomputeBracketDeadline (nba-cup-create-match.mjs) :
  // le Match du jour n'a pas de bracket, bracket_deadline doit rester NULL.
  must(
    await supabase.from("audit_logs").insert({
      actor_user_id: null,
      action: "DAILY_MATCH_DRAW",
      target_type: "series",
      target_id: sid,
      after_value: {
        runSeed: opts.runSeed,
        day,
        candidates: plan.candidates.map((x) => x.id),
        pickedIndex: plan.pickedIndex,
        forced: plan.forced,
        highlightlyId: selected[0].id,
        highlightlyIds: selected.map((x) => x.id),
        matchId: matchIds[0],
        matchIds,
        requestsRemaining: plan.requestsRemaining,
        source: opts.source,
      },
    }),
    `Journal ${day}`
  );
}
