import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmailBatch, siteUrl, unsubscribeUrl, type BatchItem } from "@/lib/email/send";
import { adminBroadcastEmail } from "@/lib/email/templates";
import { sendPushToSubscriptions } from "@/lib/push/send";
import { listOpenMatches } from "@/lib/reminders/openMatches";
import { createAckToken } from "./ackToken";
import {
  ADMIN_PUSH_EMAIL_FALLBACK,
  FALLBACK_AFTER_MS,
  FALLBACK_MAX_AGE_MS,
  TONIGHT_WINDOW_HOURS,
} from "./config";
import {
  buildPushPayload,
  countChoices,
  emailAllowed,
  emailCategory,
  pickChannel,
  resolveRecipients,
  type BroadcastChannels,
  type BroadcastKind,
  type BroadcastTarget,
  type ChannelChoice,
  type DeviceSubscription,
  type PreviewCounts,
  type Recipient,
} from "./index";

// Exécution d'un envoi admin. Idempotent : chaque (envoi, joueur, canal) est
// RÉSERVÉ dans admin_broadcast_deliveries avant d'envoyer, donc rejouer un envoi
// interrompu ne sert personne deux fois (au plus une fois, jamais deux).

export type BroadcastRow = {
  id: string;
  kind: BroadcastKind;
  title: string;
  body: string;
  email_body: string | null;
  url: string;
  target: BroadcastTarget;
  channels: BroadcastChannels;
  status: string;
  is_test: boolean;
};

export type BroadcastCounts = {
  push_sent: number;
  push_acked: number;
  email_sent: number;
  email_fallback: number;
  skipped_optout: number;
  unreachable: number;
  errors: number;
};

export type Deps = {
  client: SupabaseClient;
  push?: typeof sendPushToSubscriptions;
  emailBatch?: typeof sendEmailBatch;
  addresses?: (userIds: string[]) => Promise<Map<string, string>>;
  pause?: (ms: number) => Promise<void>;
};

const PAGE = 1000;
const IN_CHUNK = 200;
const PUSH_CHUNK = 20;
const EMAIL_CHUNK = 100;
/** Resend : ~2 requêtes par seconde. */
const EMAIL_PAUSE_MS = 600;
/** Au-delà, un envoi resté « sending » est considéré interrompu et repris. */
export const STALE_SENDING_MS = 10 * 60 * 1000;

function check(error: { message: string } | null, what: string) {
  if (error) throw new Error(`${what} : ${error.message}`);
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function readAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  what: string
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    check(error, what);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Adresses e-mail (auth.users), lues par pages. */
async function authAddresses(client: SupabaseClient, userIds: string[]): Promise<Map<string, string>> {
  const wanted = new Set(userIds);
  const out = new Map<string, string>();
  if (wanted.size === 1) {
    const { data } = await client.auth.admin.getUserById(userIds[0]);
    if (data.user?.email) out.set(userIds[0], data.user.email);
    return out;
  }
  for (let page = 1; wanted.size > 0; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: PAGE });
    check(error, "Lecture des adresses");
    for (const user of data.users) if (user.email && wanted.has(user.id)) out.set(user.id, user.email);
    if (data.users.length < PAGE) break;
  }
  return out;
}

const USER_COLUMNS = "id, pseudo, notification_preference, email_news_enabled, email_reminders_enabled";

async function competitionParticipants(client: SupabaseClient, competitionId: string): Promise<string[]> {
  // Pas de table d'inscrits : participe qui a un prono, un pari ou un bracket
  // dans la compétition (vue user_scores).
  const rows = await readAll<{ user_id: string }>(
    (from, to) => client.from("user_scores").select("user_id").eq("competition_id", competitionId).order("user_id").range(from, to),
    "Lecture des participants"
  );
  return rows.map((row) => row.user_id);
}

/** Joueurs ACTIVE à qui il manque au moins un prono sur les matchs de ce soir. */
async function missingTonight(client: SupabaseClient, activeIds: string[], nowMs: number): Promise<string[]> {
  const matches = await listOpenMatches(client, TONIGHT_WINDOW_HOURS, nowMs);
  if (matches.length === 0) return [];
  const matchIds = matches.map((m) => m.id);
  const rows = await readAll<{ user_id: string; match_id: string }>(
    (from, to) =>
      client
        .from("match_predictions")
        .select("user_id, match_id")
        .in("match_id", matchIds)
        .neq("status", "DRAFT")
        .order("user_id")
        .order("match_id")
        .range(from, to),
    "Lecture des pronos"
  );
  const done = new Set(rows.map((r) => `${r.user_id}:${r.match_id}`));
  return activeIds.filter((id) => matchIds.some((matchId) => !done.has(`${id}:${matchId}`)));
}

export type Resolved = { user: Recipient; choice: ChannelChoice }[];

/** Destinataires d'une cible avec le canal retenu pour chacun. */
export async function resolveAudience(
  client: SupabaseClient,
  target: BroadcastTarget,
  kind: BroadcastKind,
  channels: BroadcastChannels,
  nowMs: number = Date.now()
): Promise<Resolved> {
  const users = await readAll<Recipient>(
    (from, to) => client.from("users").select(USER_COLUMNS).eq("status", "ACTIVE").order("id").range(from, to),
    "Lecture des joueurs"
  );
  const activeIds = users.map((u) => u.id);
  const ids = resolveRecipients(target, {
    activeIds,
    competitionParticipantIds:
      target.type === "competition" ? await competitionParticipants(client, target.ids[0]) : undefined,
    segmentIds: target.type === "segment" ? await missingTonight(client, activeIds, nowMs) : undefined,
  });

  const subscriptions = new Map<string, DeviceSubscription[]>();
  for (const chunk of chunks(channels === "email" ? [] : ids, IN_CHUNK)) {
    const rows = await readAll<DeviceSubscription & { user_id: string }>(
      (from, to) =>
        client
          .from("push_subscriptions")
          .select("id, user_id, endpoint, p256dh_key, auth_key, last_seen_at")
          .in("user_id", chunk)
          .order("id")
          .range(from, to),
      "Lecture des abonnements push"
    );
    for (const row of rows) subscriptions.set(row.user_id, [...(subscriptions.get(row.user_id) ?? []), row]);
  }

  const byId = new Map(users.map((u) => [u.id, u]));
  return ids.map((id) => {
    const user = byId.get(id)!;
    return { user, choice: pickChannel(user, subscriptions.get(id) ?? [], nowMs, kind, channels) };
  });
}

/** Compteurs affichés avant confirmation (aucune écriture). */
export async function previewAudience(
  deps: Deps,
  target: BroadcastTarget,
  kind: BroadcastKind,
  channels: BroadcastChannels
): Promise<PreviewCounts> {
  const audience = await resolveAudience(deps.client, target, kind, channels);
  const emailIds = audience.filter((a) => a.choice.email).map((a) => a.user.id);
  const addresses = emailIds.length === 0 ? new Map<string, string>() : await (deps.addresses ?? ((ids) => authAddresses(deps.client, ids)))(emailIds);
  return countChoices(audience.map((a) => ({ choice: a.choice, hasAddress: addresses.has(a.user.id) })));
}

type Delivery = { id: string; user_id: string };

/** Réserve les livraisons ; ne renvoie que celles que CE passage a créées. */
async function reserve(client: SupabaseClient, broadcastId: string, channel: "push" | "email", userIds: string[]): Promise<Delivery[]> {
  if (userIds.length === 0) return [];
  const { data, error } = await client
    .from("admin_broadcast_deliveries")
    .upsert(
      userIds.map((user_id) => ({ broadcast_id: broadcastId, user_id, channel, status: "pending" })),
      { onConflict: "broadcast_id,user_id,channel", ignoreDuplicates: true }
    )
    .select("id, user_id");
  check(error, "Réservation des livraisons");
  return (data ?? []) as Delivery[];
}

async function setStatus(client: SupabaseClient, ids: string[], status: "sent" | "failed") {
  if (ids.length === 0) return;
  // `eq pending` : un accusé arrivé avant cette écriture reste « acked ».
  const { error } = await client
    .from("admin_broadcast_deliveries")
    .update({ status, sent_at: new Date().toISOString() })
    .in("id", ids)
    .eq("status", "pending");
  check(error, "Mise à jour des livraisons");
}

/** Envoie le push d'une livraison ; false = aucun appareil n'a pu être servi. */
async function pushOne(
  deps: Deps,
  broadcast: BroadcastRow,
  delivery: Delivery,
  subscriptions: DeviceSubscription[]
): Promise<boolean> {
  const secret = process.env.EMAIL_UNSUBSCRIBE_SECRET;
  const payload = buildPushPayload(broadcast, secret ? createAckToken(delivery.id, secret) : null);
  try {
    const { deadSubscriptionIds } = await (deps.push ?? sendPushToSubscriptions)(subscriptions, payload);
    if (deadSubscriptionIds.length > 0) {
      await deps.client.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
    }
    return deadSubscriptionIds.length < subscriptions.length;
  } catch (error) {
    console.error("admin-notify : push en échec —", error instanceof Error ? error.message : error);
    return false;
  }
}

/** Envoie les e-mails à ces joueurs (réservés ici, au plus une fois). Renvoie
 *  le nombre envoyé ; les joueurs sans adresse sont marqués « skipped ». */
async function emailUsers(deps: Deps, broadcast: BroadcastRow, users: Recipient[]): Promise<number> {
  if (users.length === 0) return 0;
  const { client } = deps;
  const reserved = await reserve(client, broadcast.id, "email", users.map((u) => u.id));
  if (reserved.length === 0) return 0;

  const addresses = await (deps.addresses ?? ((ids) => authAddresses(client, ids)))(reserved.map((d) => d.user_id));
  const withoutAddress = reserved.filter((d) => !addresses.has(d.user_id)).map((d) => d.id);
  if (withoutAddress.length > 0) {
    await client.from("admin_broadcast_deliveries").update({ status: "skipped" }).in("id", withoutAddress);
  }

  const byId = new Map(users.map((u) => [u.id, u]));
  const category = emailCategory(broadcast.kind);
  const items: (BatchItem & { deliveryId: string })[] = reserved
    .filter((d) => addresses.has(d.user_id))
    .map((d) => {
      const unsubscribe = category ? { userId: d.user_id, scope: category } : null;
      const content = adminBroadcastEmail({
        pseudo: byId.get(d.user_id)!.pseudo,
        title: broadcast.title,
        body: broadcast.body,
        emailBody: broadcast.email_body,
        url: `${siteUrl()}${broadcast.url}`,
        unsubscribeUrl: unsubscribe ? unsubscribeUrl(unsubscribe.userId, unsubscribe.scope) : null,
        manageUrl: `${siteUrl()}/profile/notifications`,
      });
      return { deliveryId: d.id, email: { to: addresses.get(d.user_id)!, ...content }, unsubscribe };
    });

  let sent = 0;
  const pause = deps.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (const [index, chunk] of chunks(items, EMAIL_CHUNK).entries()) {
    if (index > 0) await pause(EMAIL_PAUSE_MS);
    try {
      const failed = new Set(await (deps.emailBatch ?? sendEmailBatch)(chunk));
      await setStatus(client, chunk.filter((_, i) => !failed.has(i)).map((item) => item.deliveryId), "sent");
      await setStatus(client, chunk.filter((_, i) => failed.has(i)).map((item) => item.deliveryId), "failed");
      sent += chunk.length - failed.size;
    } catch (error) {
      console.error("admin-notify : lot d'e-mails en échec —", error instanceof Error ? error.message : error);
      await setStatus(client, chunk.map((item) => item.deliveryId), "failed");
    }
  }
  return sent;
}

/** Compteurs relus depuis les livraisons (vrais aussi après une reprise). */
export async function deliveryCounts(
  client: SupabaseClient,
  broadcastId: string
): Promise<Pick<BroadcastCounts, "push_sent" | "push_acked" | "email_sent" | "email_fallback" | "errors">> {
  const rows = await readAll<{ user_id: string; channel: string; status: string; fallback_done: boolean }>(
    (from, to) =>
      client
        .from("admin_broadcast_deliveries")
        .select("user_id, channel, status, fallback_done")
        .eq("broadcast_id", broadcastId)
        .order("id")
        .range(from, to),
    "Lecture des livraisons"
  );
  const fallbackUsers = new Set(rows.filter((r) => r.channel === "push" && r.fallback_done).map((r) => r.user_id));
  const delivered = (r: { status: string }) => r.status === "sent" || r.status === "acked";
  return {
    push_sent: rows.filter((r) => r.channel === "push" && delivered(r)).length,
    push_acked: rows.filter((r) => r.channel === "push" && r.status === "acked").length,
    email_sent: rows.filter((r) => r.channel === "email" && delivered(r)).length,
    email_fallback: rows.filter((r) => r.channel === "email" && delivered(r) && fallbackUsers.has(r.user_id)).length,
    errors: rows.filter((r) => r.status === "failed").length,
  };
}

/** Exécute un envoi déjà passé en « sending » par l'appelant. */
export async function executeBroadcast(deps: Deps, broadcast: BroadcastRow, nowMs: number = Date.now()): Promise<BroadcastCounts> {
  const { client } = deps;
  try {
    const audience = await resolveAudience(client, broadcast.target, broadcast.kind, broadcast.channels, nowMs);

    const pushTargets = audience.filter((a) => a.choice.push.length > 0);
    const pushSubs = new Map(pushTargets.map((a) => [a.user.id, a.choice.push]));
    // Tous les appareils morts en mode « automatique » : bascule sur l'e-mail.
    const deadFallback: Recipient[] = [];
    const byId = new Map(audience.map((a) => [a.user.id, a.user]));

    for (const chunk of chunks(pushTargets, PUSH_CHUNK)) {
      const reserved = await reserve(client, broadcast.id, "push", chunk.map((a) => a.user.id));
      const results = await Promise.all(
        reserved.map(async (d) => ({ d, ok: await pushOne(deps, broadcast, d, pushSubs.get(d.user_id)!) }))
      );
      await setStatus(client, results.filter((r) => r.ok).map((r) => r.d.id), "sent");
      await setStatus(client, results.filter((r) => !r.ok).map((r) => r.d.id), "failed");
      if (broadcast.channels === "auto") {
        for (const { d, ok } of results) {
          const user = byId.get(d.user_id)!;
          if (!ok && emailAllowed(user, broadcast.kind)) deadFallback.push(user);
        }
      }
    }

    await emailUsers(deps, broadcast, [...audience.filter((a) => a.choice.email).map((a) => a.user), ...deadFallback]);

    const delivered = await deliveryCounts(client, broadcast.id);
    const emailIds = audience.filter((a) => a.choice.email).map((a) => a.user.id);
    const addresses = emailIds.length === 0 ? new Map<string, string>() : await (deps.addresses ?? ((ids) => authAddresses(client, ids)))(emailIds);
    const preview = countChoices(audience.map((a) => ({ choice: a.choice, hasAddress: addresses.has(a.user.id) })));
    const counts: BroadcastCounts = { ...delivered, skipped_optout: preview.optout, unreachable: preview.unreachable };

    const { error } = await client
      .from("admin_broadcasts")
      .update({ status: "sent", sent_at: new Date().toISOString(), counts })
      .eq("id", broadcast.id);
    check(error, "Clôture de l'envoi");
    return counts;
  } catch (error) {
    await client.from("admin_broadcasts").update({ status: "failed" }).eq("id", broadcast.id);
    throw error;
  }
}

/** Envoie les messages programmés dus et reprend les envois interrompus. */
export async function runDueBroadcasts(deps: Deps, nowMs: number = Date.now()): Promise<{ sent: number; failed: number }> {
  const { client } = deps;
  const now = new Date(nowMs).toISOString();
  const staleBefore = new Date(nowMs - STALE_SENDING_MS).toISOString();

  // Prise de possession conditionnelle : deux passages ne prennent pas le même.
  const [due, stale] = await Promise.all([
    client
      .from("admin_broadcasts")
      .update({ status: "sending", started_at: now })
      .eq("status", "scheduled")
      .lte("scheduled_at", now)
      .select("*"),
    client
      .from("admin_broadcasts")
      .update({ started_at: now })
      .eq("status", "sending")
      .lte("started_at", staleBefore)
      .select("*"),
  ]);
  check(due.error, "Lecture des envois programmés");
  check(stale.error, "Lecture des envois interrompus");

  const result = { sent: 0, failed: 0 };
  for (const row of [...(due.data ?? []), ...(stale.data ?? [])] as BroadcastRow[]) {
    try {
      await executeBroadcast(deps, row, nowMs);
      result.sent += 1;
    } catch (error) {
      console.error(`admin-notify : envoi ${row.id} en échec —`, error instanceof Error ? error.message : error);
      result.failed += 1;
    }
  }
  return result;
}

/** E-mail unique aux joueurs dont le push n'a pas été accusé après 15 minutes. */
export async function runEmailFallback(
  deps: Deps,
  nowMs: number = Date.now(),
  enabled: boolean = ADMIN_PUSH_EMAIL_FALLBACK
): Promise<{ emailed: number; disabled?: boolean }> {
  if (!enabled) return { emailed: 0, disabled: true };
  const { client } = deps;

  // Prise de possession : fallback_done passe à true une seule fois.
  const { data, error } = await client
    .from("admin_broadcast_deliveries")
    .update({ fallback_done: true })
    .eq("channel", "push")
    .eq("fallback_done", false)
    .in("status", ["sent", "pending"])
    .lte("sent_at", new Date(nowMs - FALLBACK_AFTER_MS).toISOString())
    .gte("sent_at", new Date(nowMs - FALLBACK_MAX_AGE_MS).toISOString())
    .select("broadcast_id, user_id");
  check(error, "Lecture des push sans accusé");

  const byBroadcast = new Map<string, string[]>();
  for (const row of (data ?? []) as { broadcast_id: string; user_id: string }[]) {
    byBroadcast.set(row.broadcast_id, [...(byBroadcast.get(row.broadcast_id) ?? []), row.user_id]);
  }

  let emailed = 0;
  for (const [broadcastId, userIds] of byBroadcast) {
    const { data: broadcast, error: broadcastError } = await client
      .from("admin_broadcasts")
      .select("*")
      .eq("id", broadcastId)
      .maybeSingle();
    check(broadcastError, "Lecture de l'envoi");
    if (!broadcast) continue;
    const row = broadcast as BroadcastRow;
    const users: Recipient[] = [];
    for (const chunk of chunks(userIds, IN_CHUNK)) {
      const { data: userRows, error: usersError } = await client.from("users").select(USER_COLUMNS).in("id", chunk).eq("status", "ACTIVE");
      check(usersError, "Lecture des joueurs");
      users.push(...((userRows ?? []) as Recipient[]).filter((u) => emailAllowed(u, row.kind)));
    }
    emailed += await emailUsers(deps, row, users);
  }
  return { emailed };
}
