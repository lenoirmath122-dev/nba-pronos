import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceClient } from "@/lib/supabase/service";
import { parisDateKey, parisLocalToUtcIso } from "@/lib/dates/paris";
import { getAllTeams } from "@/lib/queries/teams";
import { personalRecap } from "@/lib/recaps/build";
import { loadCompetitionRecap, loadUpcomingMatches } from "@/lib/recaps/load";
import { dailyPeriod, recapBoundaryIso } from "@/lib/recaps/period";
import { kickoffHour } from "@/lib/recaps/text";
import { getTrashTalkArticles } from "@/lib/recaps/trashtalkFeed";
import { journalPath } from "@/lib/nightJournal/notifyText";
import { loadJournalNotice } from "@/lib/nightJournal/notice";
import { recapSendIso } from "@/lib/recaps/period";
import { hasActivePush, reminderCoveredByPush, resultCoveredByPush } from "./channel";
import { isReminderDue, isResultWindow, RESULT_LAST_HOUR } from "./schedule";
import { sendEmail, siteUrl, unsubscribeUrl, type OutgoingEmail } from "./send";
import { relanceEmail, reminderEmail, resultEmail, type EmailContent, type NextMatch, type ResultLine } from "./templates";
import { createUnsubscribeToken } from "./unsubscribe";

// Envois planifiés : résultat du matin, relance unique, rappel du soir.
// Appelé toutes les 15 minutes par /api/emails?kind=tick (workflow GitHub
// `emails.yml`) ; chaque type décide seul s'il est dû (horaires dans schedule.ts).
//
// Idempotence : `email_log` porte une ligne par (joueur, type, clé). La ligne
// est RÉSERVÉE avant l'envoi (deux passages simultanés ne peuvent pas envoyer
// deux fois) et supprimée si l'envoi échoue (le passage suivant réessaie).
// Clés : RESULT = date Paris du matin ; REMINDER = date Paris du soir ;
// RELANCE = '' (une seule dans la vie du compte). Aucune adresse dans les logs.
//
// Push actif (channel.ts) : un joueur dont le push couvre l'événement ne reçoit
// pas l'e-mail.

export type EmailKind = "RESULT" | "RELANCE" | "REMINDER";

export type EmailRunResult = {
  skipped?: string;
  kind: EmailKind;
  candidates: number;
  sent: number;
  failed: number;
  /** Joueurs écartés parce que leur push actif remplace l'e-mail. */
  coveredByPush?: number;
  dryRun?: boolean;
  /** Dry-run seulement : sujets des premiers e-mails qui seraient envoyés. */
  preview?: string[];
};

type Options = { force?: boolean; onlyUserId?: string; dryRun?: boolean };

const MAX_DELAY_MS = 3 * 60 * 60 * 1000;
const REMINDER_HORIZON_MS = 12 * 60 * 60 * 1000;
const RELANCE_LOOKBACK_MS = 48 * 60 * 60 * 1000;
/** Pas de pourcentage sous ce nombre de pronos (plan §1.5 : pas de chiffre sur un échantillon trop petit). */
const MIN_VOTES_FOR_SHARE = 10;
const PREVIEW_SIZE = 3;
const UTM_BASE = "utm_source=email&utm_medium=transactional";

/** Lien profond sans donnée personnelle, avec suivi de campagne. */
export function campaignUrl(path: string, campaign: "prono_reminder" | "results" | "chat_digest"): string {
  return `${siteUrl()}${path}?${UTM_BASE}&utm_campaign=${campaign}`;
}

/** Lien profond du Journal depuis l'e-mail : ouvre la popup et marque la vue (source « email »). */
function journalEmailUrl(): string {
  return `${siteUrl()}${journalPath("email")}&${UTM_BASE}&utm_campaign=journal`;
}

function skipReason(kind: EmailKind, nowMs: number): string | null {
  if (kind === "REMINDER") return null; // décidé match par match (isReminderDue)
  if (kind === "RESULT") return isResultWindow(nowMs) ? null : "hors de la plage 9h-12h (Paris)";
  const boundaryMs = Date.parse(recapBoundaryIso(parisDateKey(nowMs)));
  if (nowMs < boundaryMs) return "avant 10h (Paris)";
  if (nowMs > boundaryMs + MAX_DELAY_MS) return "trop tard dans la journée";
  return null;
}

/** Après l'heure d'envoi du récap, l'e-mail attend encore au plus ce délai que le Journal soit prêt, puis part sans lien. */
export const JOURNAL_EMAIL_GRACE_MS = 30 * 60 * 1000;

/**
 * Pur : le résultat du matin doit-il attendre le Journal de la nuit ? Seulement quand le
 * Journal est actif et que l'heure d'envoi tombe dans la plage d'envoi (sinon l'e-mail
 * ne partirait jamais). Avant l'heure d'envoi : attendre ; ensuite, attendre tant que
 * l'édition peut encore arriver (`pending`), dans la limite de la grâce.
 */
export function journalEmailHold(input: { journal: "off" | "pending" | "none" | "ready"; nowMs: number; sendMs: number; windowEndMs: number }): string | null {
  const { journal, nowMs, sendMs, windowEndMs } = input;
  if (journal === "off" || sendMs >= windowEndMs) return null;
  if (nowMs < sendMs) return "attend l'heure d'envoi du Journal de la nuit";
  if (journal === "pending" && nowMs < sendMs + JOURNAL_EMAIL_GRACE_MS) return "attend la génération du Journal de la nuit";
  return null;
}

/** Fin (exclue) de la plage d'envoi du résultat du matin, le jour Paris de `dateKey`. */
function resultWindowEndMs(dateKey: string): number {
  return Date.parse(parisLocalToUtcIso(`${dateKey}T${String(RESULT_LAST_HOUR).padStart(2, "0")}:00`));
}

/** Le calcul de la nuit est-il terminé ? Renvoie la raison de l'attente, ou null si prêt. Pur. */
export function nightNotReadyReason(matchStatuses: string[], unscoredPredictions: number): string | null {
  if (matchStatuses.some((status) => status === "SCHEDULED" || status === "IN_PROGRESS")) {
    return "des matchs de la nuit ne sont pas finis";
  }
  if (unscoredPredictions > 0) return "le calcul des points n'est pas terminé";
  return null;
}

async function resultsNotReadyReason(
  service: SupabaseClient,
  competitionId: string,
  startIso: string,
  endIso: string
): Promise<string | null> {
  const { data: matchesData, error } = await service
    .from("matches")
    .select("id, status")
    .eq("competition_id", competitionId)
    .gte("scheduled_at", startIso)
    .lt("scheduled_at", endIso);
  if (error) throw new Error(`Lecture des matchs de la nuit : ${error.message}`);
  const matches = (matchesData ?? []) as { id: string; status: string }[];
  const finishedIds = matches.filter((match) => match.status === "FINISHED").map((match) => match.id);
  let unscored = 0;
  if (finishedIds.length > 0) {
    const { count, error: unscoredError } = await service
      .from("match_predictions")
      .select("match_id", { count: "exact", head: true })
      .in("match_id", finishedIds)
      .neq("status", "DRAFT")
      .is("scored_at", null);
    if (unscoredError) throw new Error(`Lecture des pronos non calculés : ${unscoredError.message}`);
    unscored = count ?? 0;
  }
  return nightNotReadyReason(
    matches.map((match) => match.status),
    unscored
  );
}

async function emailAddress(service: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await service.auth.admin.getUserById(userId);
  return data.user?.email ?? null;
}

/** Envoie un lot : réserve la ligne email_log, envoie, libère la ligne en cas d'échec. */
async function deliver(
  service: SupabaseClient,
  kind: EmailKind,
  refKey: string,
  sendDate: string,
  items: { userId: string; build: (email: string) => { content: EmailContent; scope: "results" | "reminders" | null } | null }[],
  dryRun: boolean
): Promise<{ sent: number; failed: number; preview: string[] }> {
  let sent = 0;
  let failed = 0;
  const preview: string[] = [];
  for (const item of items) {
    const address = await emailAddress(service, item.userId);
    if (!address) continue;
    const built = item.build(address);
    if (!built) continue;
    if (dryRun) {
      sent += 1;
      if (preview.length < PREVIEW_SIZE) preview.push(built.content.subject);
      continue;
    }
    const { error: reserveError } = await service
      .from("email_log")
      .insert({ user_id: item.userId, kind, ref_key: refKey, send_date: sendDate, status: "RESERVED" });
    // Violation d'unicité : déjà servi pour cette clé (ou relance déjà envoyée).
    if (reserveError) continue;
    try {
      const outgoing: OutgoingEmail = { to: address, ...built.content };
      const providerId = await sendEmail(outgoing, built.scope ? { userId: item.userId, scope: built.scope } : null);
      await service
        .from("email_log")
        .update({ provider_id: providerId, status: "SENT" })
        .eq("user_id", item.userId)
        .eq("kind", kind)
        .eq("ref_key", refKey);
      sent += 1;
    } catch (error) {
      console.error(`runEmails ${kind} : envoi en échec —`, error instanceof Error ? error.message : error);
      await service.from("email_log").delete().eq("user_id", item.userId).eq("kind", kind).eq("ref_key", refKey);
      failed += 1;
    }
  }
  return { sent, failed, preview };
}

async function alreadyEmailed(service: SupabaseClient, kind: EmailKind, refKey: string): Promise<Set<string>> {
  const { data } = await service.from("email_log").select("user_id").eq("kind", kind).eq("ref_key", refKey);
  return new Set((data ?? []).map((row) => row.user_id as string));
}

type EligibleUser = { id: string; pseudo: string; recap_enabled: boolean };

export async function runEmails(kind: EmailKind, nowMs: number = Date.now(), options: Options = {}): Promise<EmailRunResult> {
  const base = { kind, candidates: 0, sent: 0, failed: 0, ...(options.dryRun ? { dryRun: true } : {}) };
  if (!options.force) {
    const reason = skipReason(kind, nowMs);
    if (reason) return { ...base, skipped: reason };
  }
  const service = getServiceClient();
  const sendDate = parisDateKey(nowMs);
  const dryRun = options.dryRun === true;

  if (kind === "RELANCE") return runRelance(service, nowMs, sendDate, options, base);

  const { data: competition, error: competitionError } = await service
    .from("competitions")
    .select("id")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string }>();
  if (competitionError) throw new Error(`Lecture de la compétition : ${competitionError.message}`);
  if (!competition) return { ...base, skipped: "aucune compétition active" };

  const [upcoming, teams] = await Promise.all([loadUpcomingMatches(service, competition.id, nowMs), getAllTeams()]);
  const abbreviationById = new Map(teams.map((team) => [team.id, team.abbreviation]));
  const labelOf = (match: { homeTeamId: string; awayTeamId: string }) =>
    `${abbreviationById.get(match.homeTeamId) ?? "?"} - ${abbreviationById.get(match.awayTeamId) ?? "?"}`;

  // Éligibles : actifs, préférence de la catégorie activée, pas déjà servis pour cette clé.
  async function eligibleUsers(): Promise<EligibleUser[]> {
    let usersQuery = service
      .from("users")
      .select("id, pseudo, recap_enabled")
      .eq("status", "ACTIVE")
      .eq(kind === "RESULT" ? "email_results_enabled" : "email_reminders_enabled", true);
    if (options.onlyUserId) usersQuery = usersQuery.eq("id", options.onlyUserId);
    const { data } = await usersQuery;
    const done = await alreadyEmailed(service, kind, sendDate);
    return ((data ?? []) as EligibleUser[]).filter((user) => !done.has(user.id));
  }

  if (kind === "REMINDER") {
    const horizon = upcoming.matches.filter((match) => Date.parse(match.scheduledAt) - nowMs <= REMINDER_HORIZON_MS);
    // `force` (essai manuel) : tout match de l'horizon est « dû », sans attendre l'heure cible.
    const due = options.force ? horizon : horizon.filter((match) => isReminderDue(Date.parse(match.scheduledAt), nowMs));
    if (due.length === 0) return { ...base, skipped: "aucun rappel dû à cette heure" };
    const users = await eligibleUsers();
    if (users.length === 0) return base;

    const activePush = await hasActivePush(service, users.map((user) => user.id));
    const reachable = users.filter((user) => !reminderCoveredByPush({ activePush: activePush.has(user.id) }));
    const coveredByPush = users.length - reachable.length;

    const dueIds = new Set(due.map((match) => match.id));
    const planned = reachable.flatMap((user) => {
      const predicted = upcoming.predictedByUser.get(user.id) ?? new Set<string>();
      const missing = horizon.filter((match) => !predicted.has(match.id));
      const lead = missing.find((match) => dueIds.has(match.id));
      return lead ? [{ user, lead, missing }] : [];
    });
    if (planned.length === 0) return { ...base, coveredByPush };

    const leadIds = [...new Set(planned.map((entry) => entry.lead.id))];
    const { data: counts } = await service.rpc("home_match_vote_counts", { p_match_ids: leadIds });
    const shareByMatch = new Map<string, number>();
    for (const row of (counts ?? []) as { match_id: string; total: number; home_votes: number }[]) {
      if (row.total >= MIN_VOTES_FOR_SHARE) shareByMatch.set(row.match_id, Math.round((row.home_votes / row.total) * 100));
    }
    const playUrl = campaignUrl("/play", "prono_reminder");
    const manageUrl = `${siteUrl()}/profile/notifications`;

    const result = await deliver(
      service,
      kind,
      sendDate,
      sendDate,
      planned.map(({ user, lead, missing }) => ({
        userId: user.id,
        build: () => ({
          scope: "reminders" as const,
          content: reminderEmail({
            pseudo: user.pseudo,
            matchLabel: labelOf(lead),
            kickoff: kickoffHour(lead.scheduledAt),
            homeSharePercent: shareByMatch.get(lead.id) ?? null,
            homeAbbreviation: abbreviationById.get(lead.homeTeamId) ?? "?",
            awayAbbreviation: abbreviationById.get(lead.awayTeamId) ?? "?",
            others: missing
              .filter((match) => match.id !== lead.id)
              .map((match) => ({ label: labelOf(match), kickoff: kickoffHour(match.scheduledAt) })),
            playUrl,
            manageUrl,
            unsubscribeUrl: unsubscribeUrl(user.id, "reminders"),
          }),
        }),
      })),
      dryRun
    );
    return { ...base, candidates: planned.length, coveredByPush, ...result };
  }

  // RESULT : attend que la nuit soit entièrement calculée.
  const boundaryMs = Date.parse(recapBoundaryIso(sendDate));
  const period = { ...dailyPeriod(nowMs), endIso: new Date(boundaryMs).toISOString(), inProgress: false };
  if (!options.force) {
    const waiting = await resultsNotReadyReason(service, competition.id, period.startIso, period.endIso);
    if (waiting) return { ...base, skipped: waiting };
  }
  const users = await eligibleUsers();
  if (users.length === 0) return base;
  // Journal de la nuit (Lot 4) : l'e-mail renvoie vers l'édition publiée du jour. Il attend
  // l'heure d'envoi du récap puis, brièvement, la génération (jamais indéfiniment).
  const journalNotice = await loadJournalNotice(sendDate, nowMs, users.map((user) => user.id), { client: service });
  if (!options.force) {
    const hold = journalEmailHold({
      journal: journalNotice.kind,
      nowMs,
      sendMs: Date.parse(recapSendIso(sendDate)),
      windowEndMs: resultWindowEndMs(sendDate),
    });
    if (hold) return { ...base, skipped: hold };
  }
  const activePush = await hasActivePush(service, users.map((user) => user.id));
  const reachable = users.filter(
    (user) => !resultCoveredByPush({ activePush: activePush.has(user.id), recapEnabled: user.recap_enabled })
  );
  const coveredByPush = users.length - reachable.length;

  const recap = await loadCompetitionRecap(service, competition.id, period, getTrashTalkArticles);
  const played = reachable.filter((user) => personalRecap(recap, user.id)?.played);
  if (played.length === 0) return { ...base, coveredByPush };

  const nightLabel = new Map(recap.nightMatches.map((match) => [match.id, match.label]));
  const { data: predictionRows } =
    nightLabel.size > 0
      ? await service
          .from("match_predictions")
          .select("user_id, match_id, is_winner_correct, margin_diff, points_awarded")
          .in("match_id", [...nightLabel.keys()])
          .in("user_id", played.map((user) => user.id))
          .neq("status", "DRAFT")
          .not("scored_at", "is", null)
      : { data: [] };
  const linesByUser = new Map<string, ResultLine[]>();
  for (const row of (predictionRows ?? []) as {
    user_id: string;
    match_id: string;
    is_winner_correct: boolean | null;
    margin_diff: number | null;
    points_awarded: number | null;
  }[]) {
    const list = linesByUser.get(row.user_id) ?? [];
    list.push({
      label: nightLabel.get(row.match_id) ?? "Match",
      winnerCorrect: row.is_winner_correct === true,
      marginDiff: row.margin_diff,
      points: row.points_awarded ?? 0,
    });
    linesByUser.set(row.user_id, list);
  }

  const playUrl = campaignUrl("/play", "results");
  const manageUrl = `${siteUrl()}/profile/notifications`;
  const result = await deliver(
    service,
    kind,
    sendDate,
    sendDate,
    played.map((user) => ({
      userId: user.id,
      build: () => {
        const me = personalRecap(recap, user.id);
        if (!me) return null;
        const predicted = upcoming.predictedByUser.get(user.id) ?? new Set<string>();
        const nextMatch = upcoming.matches.find((match) => !predicted.has(match.id));
        const next: NextMatch | null = nextMatch ? { label: labelOf(nextMatch), kickoff: kickoffHour(nextMatch.scheduledAt) } : null;
        return {
          scope: "results" as const,
          content: resultEmail({
            pseudo: user.pseudo,
            pointsGained: me.pointsGained,
            rank: me.rank,
            rankDelta: me.rankDelta,
            lines: linesByUser.get(user.id) ?? [],
            next,
            playUrl,
            manageUrl,
            unsubscribeUrl: unsubscribeUrl(user.id, "results"),
            ...(journalNotice.kind === "ready" ? { journal: { headline: journalNotice.headlineFor(user.id), url: journalEmailUrl() } } : {}),
          }),
        };
      },
    })),
    dryRun
  );
  return { ...base, candidates: played.length, coveredByPush, ...result };
}

async function runRelance(
  service: SupabaseClient,
  nowMs: number,
  sendDate: string,
  options: Options,
  base: { kind: EmailKind; candidates: number; sent: number; failed: number }
): Promise<EmailRunResult> {
  let pendingQuery = service
    .from("users")
    .select("id, pseudo")
    .eq("status", "PENDING")
    .gte("created_at", new Date(nowMs - RELANCE_LOOKBACK_MS).toISOString());
  if (options.onlyUserId) pendingQuery = pendingQuery.eq("id", options.onlyUserId);
  const { data: pendingData } = await pendingQuery;
  const pending = (pendingData ?? []) as { id: string; pseudo: string }[];
  if (pending.length === 0) return base;

  // Une seule relance dans la vie d'un compte en attente.
  const [{ data: relanced }, { data: scoredData }] = await Promise.all([
    service.from("email_log").select("user_id").eq("kind", "RELANCE").in("user_id", pending.map((u) => u.id)),
    service
      .from("match_predictions")
      .select("user_id, points_awarded")
      .in("user_id", pending.map((u) => u.id))
      .neq("status", "DRAFT")
      .not("scored_at", "is", null),
  ]);
  const alreadyRelanced = new Set((relanced ?? []).map((row) => row.user_id as string));
  const pointsByUser = new Map<string, number>();
  for (const row of (scoredData ?? []) as { user_id: string; points_awarded: number | null }[]) {
    pointsByUser.set(row.user_id, (pointsByUser.get(row.user_id) ?? 0) + (row.points_awarded ?? 0));
  }
  const targets = pending.filter((user) => pointsByUser.has(user.id) && !alreadyRelanced.has(user.id));
  const secret = process.env.EMAIL_UNSUBSCRIBE_SECRET;
  if (targets.length > 0 && !secret) throw new Error("Variable d'environnement manquante : EMAIL_UNSUBSCRIBE_SECRET");

  const result = await deliver(
    service,
    "RELANCE",
    "",
    sendDate,
    targets.map((user) => ({
      userId: user.id,
      build: () => ({
        scope: null,
        content: relanceEmail({
          pseudo: user.pseudo,
          pointsPending: pointsByUser.get(user.id) ?? 0,
          validateUrl: `${siteUrl()}/api/email/validate?token=${encodeURIComponent(createUnsubscribeToken(user.id, "validate", secret!))}`,
        }),
      }),
    })),
    options.dryRun === true
  );
  return { ...base, candidates: targets.length, ...result };
}
