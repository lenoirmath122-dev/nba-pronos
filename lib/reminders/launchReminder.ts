import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parisDateKey, parisLocalToUtcIso } from "@/lib/dates/paris";
import { hasActivePush } from "@/lib/email/channel";
import { sendEmail, siteUrl, unsubscribeUrl } from "@/lib/email/send";
import { launchEmail } from "@/lib/email/templates";
import { composeLaunchPush } from "@/lib/push/launchMessage";
import { sendPushToSubscriptions, ttlUntil, type PushSubscriptionRow } from "@/lib/push/send";
import { kickoffHour } from "@/lib/recaps/text";
import { getServiceClient } from "@/lib/supabase/service";

// Rappel de lancement de la Christmas Cup : envoi UNIQUE le 17/12/2026 à partir
// de 9h (Paris), à tous les joueurs ACTIVE. Push si le push est actif, sinon
// e-mail (si les rappels par e-mail sont activés : un refus est respecté). Un
// joueur dont tous les abonnements push sont morts bascule sur l'e-mail.
//
// Pas de migration : la ligne est RÉSERVÉE avant l'envoi dans les journaux
// existants, sous le type MATCH_AVAILABLE (reminder_log, ref_id = premier match ;
// email_log, ref_key = LAUNCH_KEY). Deux passages ne peuvent donc pas servir
// deux fois le même joueur. La fenêtre datée rend la route inerte ensuite.

export const LAUNCH_DAY = "2026-12-17";
export const LAUNCH_KEY = "lancement-christmas-cup-2026";
const KIND = "MATCH_AVAILABLE";
const FIRST_HOUR = "09:00";
const NIGHT_END = "2026-12-18T09:00";
const LAST_HOUR = "12:00"; // exclu : plus un rappel « du matin »

export type LaunchResult = {
  skipped?: string;
  dryRun?: boolean;
  push: number;
  email: number;
  /** Ni push, ni e-mail de rappel activé. */
  unreachable: number;
  alreadySent: number;
  failed: number;
};

type Options = { dryRun?: boolean };
type Deps = {
  client?: SupabaseClient;
  push?: typeof sendPushToSubscriptions;
  email?: typeof sendEmail;
  address?: (userId: string) => Promise<string | null>;
};
type UserRow = { id: string; pseudo: string; email_reminders_enabled: boolean };

function check(error: { message: string } | null, what: string) {
  if (error) throw new Error(`${what} : ${error.message}`);
}

export async function runLaunchReminder(nowMs: number = Date.now(), options: Options = {}, deps: Deps = {}): Promise<LaunchResult> {
  const dryRun = options.dryRun === true;
  const result: LaunchResult = { push: 0, email: 0, unreachable: 0, alreadySent: 0, failed: 0, ...(dryRun ? { dryRun } : {}) };
  // Le dry-run ne fait que compter : il ignore l'horaire.
  if (!dryRun) {
    const from = Date.parse(parisLocalToUtcIso(`${LAUNCH_DAY}T${FIRST_HOUR}`));
    const to = Date.parse(parisLocalToUtcIso(`${LAUNCH_DAY}T${LAST_HOUR}`));
    if (nowMs < from || nowMs >= to) return { ...result, skipped: `hors du créneau (${LAUNCH_DAY}, 9h-12h Paris)` };
  }
  const client = deps.client ?? getServiceClient();
  const pushSender = deps.push ?? sendPushToSubscriptions;
  const emailSender = deps.email ?? sendEmail;
  const address =
    deps.address ??
    (async (userId: string) => {
      const { data } = await client.auth.admin.getUserById(userId);
      return data.user?.email ?? null;
    });

  const { data: competition, error: competitionError } = await client
    .from("competitions")
    .select("id")
    .eq("status", "ACTIVE")
    .eq("type", "DAILY_MATCH")
    .maybeSingle();
  check(competitionError, "Lecture de la compétition");
  if (!competition) return { ...result, skipped: "aucune compétition active" };

  const { data: matchesData, error: matchesError } = await client
    .from("matches")
    .select("id, home_team_id, away_team_id, scheduled_at")
    .eq("competition_id", (competition as { id: string }).id)
    .eq("status", "SCHEDULED")
    .gt("scheduled_at", new Date(nowMs).toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(1);
  check(matchesError, "Lecture du premier match");
  const first = ((matchesData ?? []) as { id: string; home_team_id: string; away_team_id: string; scheduled_at: string }[])[0];
  // Le texte dit « cette nuit » : le premier match doit tomber dans la nuit qui suit.
  if (!first || Date.parse(first.scheduled_at) >= Date.parse(parisLocalToUtcIso(NIGHT_END))) {
    return { ...result, skipped: "pas de match la nuit du lancement" };
  }

  const [{ data: teamsData, error: teamsError }, { data: usersData, error: usersError }, pushLog, emailLog] = await Promise.all([
    client.from("teams").select("id, abbreviation").in("id", [first.home_team_id, first.away_team_id]),
    client.from("users").select("id, pseudo, email_reminders_enabled").eq("status", "ACTIVE"),
    client.from("reminder_log").select("user_id").eq("kind", KIND).eq("ref_id", first.id),
    client.from("email_log").select("user_id").eq("kind", KIND).eq("ref_key", LAUNCH_KEY),
  ]);
  check(teamsError, "Lecture des équipes");
  check(usersError, "Lecture des joueurs");
  check(pushLog.error, "Lecture de reminder_log");
  check(emailLog.error, "Lecture de email_log");

  const abbreviation = new Map(((teamsData ?? []) as { id: string; abbreviation: string }[]).map((t) => [t.id, t.abbreviation]));
  const match = {
    home: abbreviation.get(first.home_team_id) ?? "?",
    away: abbreviation.get(first.away_team_id) ?? "?",
    kickoff: kickoffHour(first.scheduled_at),
  };
  const served = new Set([...(pushLog.data ?? []), ...(emailLog.data ?? [])].map((row) => row.user_id as string));
  const users = ((usersData ?? []) as UserRow[]).filter((user) => !served.has(user.id));
  result.alreadySent = served.size;
  if (users.length === 0) return result;

  const ids = users.map((user) => user.id);
  const [activePush, { data: subscriptionsData, error: subscriptionsError }] = await Promise.all([
    hasActivePush(client, ids),
    client.from("push_subscriptions").select("id, user_id, endpoint, p256dh_key, auth_key").in("user_id", ids),
  ]);
  check(subscriptionsError, "Lecture des abonnements push");
  const subscriptionsByUser = new Map<string, PushSubscriptionRow[]>();
  for (const row of (subscriptionsData ?? []) as (PushSubscriptionRow & { user_id: string })[]) {
    subscriptionsByUser.set(row.user_id, [...(subscriptionsByUser.get(row.user_id) ?? []), row]);
  }

  for (const user of users) {
    // Un joueur en échec ne bloque pas les suivants.
    try {
      const subscriptions = activePush.has(user.id) ? (subscriptionsByUser.get(user.id) ?? []) : [];
      if (subscriptions.length > 0) {
        if (dryRun) {
          result.push += 1;
          continue;
        }
        const { error: reserveError } = await client.from("reminder_log").insert({ user_id: user.id, kind: KIND, ref_id: first.id });
        if (reserveError) continue; // déjà servi par un autre passage
        const { deadSubscriptionIds } = await pushSender(subscriptions, composeLaunchPush(match), {
          ttlSeconds: ttlUntil(first.scheduled_at),
        }).catch(async (error: unknown) => {
          await client.from("reminder_log").delete().eq("user_id", user.id).eq("kind", KIND).eq("ref_id", first.id);
          throw error;
        });
        if (deadSubscriptionIds.length > 0) await client.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
        if (deadSubscriptionIds.length < subscriptions.length) {
          result.push += 1;
          continue;
        }
      }

      if (!user.email_reminders_enabled) {
        result.unreachable += 1;
        continue;
      }
      if (dryRun) {
        result.email += 1;
        continue;
      }
      const to = await address(user.id);
      if (!to) {
        result.unreachable += 1;
        continue;
      }
      const { error: reserveError } = await client
        .from("email_log")
        .insert({ user_id: user.id, kind: KIND, ref_key: LAUNCH_KEY, send_date: parisDateKey(nowMs), status: "RESERVED" });
      if (reserveError) continue;
      try {
        const content = launchEmail({
          pseudo: user.pseudo,
          matchLabel: `${match.home} - ${match.away}`,
          kickoff: match.kickoff,
          playUrl: `${siteUrl()}/play?utm_source=email&utm_medium=transactional&utm_campaign=christmas_cup_launch`,
          manageUrl: `${siteUrl()}/profile/notifications`,
          unsubscribeUrl: unsubscribeUrl(user.id, "reminders"),
        });
        const providerId = await emailSender({ to, ...content }, { userId: user.id, scope: "reminders" });
        result.email += 1;
        await client.from("email_log").update({ provider_id: providerId, status: "SENT" }).eq("user_id", user.id).eq("kind", KIND).eq("ref_key", LAUNCH_KEY);
      } catch (error) {
        await client.from("email_log").delete().eq("user_id", user.id).eq("kind", KIND).eq("ref_key", LAUNCH_KEY);
        throw error;
      }
    } catch (error) {
      console.error("runLaunchReminder : envoi en échec —", error instanceof Error ? error.message : error);
      result.failed += 1;
    }
  }
  return result;
}
