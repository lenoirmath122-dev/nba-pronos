import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parisDateKey, parisDayBoundsUtc } from "@/lib/dates/paris";
import { getServiceClient } from "@/lib/supabase/service";
import { recapBoundaryIso } from "@/lib/recaps/period";
import { sendEmail, siteUrl, unsubscribeUrl } from "./send";
import { chatMessageEmail, notifHelpEmail } from "./templates";

// E-mails « active tes notifications » pour les joueurs sans push.
//  - WELCOME : le lendemain matin de l'inscription (10h Paris, passage
//    `morning` de /api/emails), une seule fois dans la vie du compte ;
//  - CHAT : à la réception d'un message privé, au plus un par 24 h. La réponse
//    de l'équipe à un joueur suit `email_chat_enabled` (désinscription « chat »).
// Journal à part (`notif_help_email_log`) : `email_log` impose un e-mail par
// jour. Même schéma que `deliver` (run.ts) : la ligne est RÉSERVÉE avant
// l'envoi, supprimée si l'envoi échoue. Exclus : les comptes qui ont coupé
// tous leurs e-mails (résultats et rappels). Le lien de désinscription coupe
// « results », ou « reminders » si seuls les rappels sont actifs.

const CHAT_MIN_GAP_MS = 24 * 60 * 60 * 1000;
const PREVIEW_SIZE = 3;
const IN_CHUNK = 200;

export interface NotifHelpResult {
  skipped?: string;
  candidates: number;
  sent: number;
  failed: number;
  dryRun?: boolean;
  preview?: string[];
}

interface Deps {
  client?: SupabaseClient;
  send?: typeof sendEmail;
  address?: (userId: string) => Promise<string | null>;
}

interface UserRow {
  id: string;
  pseudo: string;
  email_results_enabled: boolean;
  email_reminders_enabled: boolean;
}

const USER_COLUMNS = "id, pseudo, email_results_enabled, email_reminders_enabled";

function hasAnyMailEnabled(user: UserRow): boolean {
  return user.email_results_enabled || user.email_reminders_enabled;
}

function scopeOf(user: UserRow): "results" | "reminders" {
  return user.email_results_enabled ? "results" : "reminders";
}

function resolve(deps: Deps) {
  const client = deps.client ?? getServiceClient();
  return {
    client,
    send: deps.send ?? sendEmail,
    address:
      deps.address ??
      (async (userId: string) => {
        const { data } = await client.auth.admin.getUserById(userId);
        return data.user?.email ?? null;
      }),
  };
}

async function idsWithPush(client: SupabaseClient, userIds: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < userIds.length; i += IN_CHUNK) {
    const { data } = await client.from("push_subscriptions").select("user_id").in("user_id", userIds.slice(i, i + IN_CHUNK));
    for (const row of (data ?? []) as { user_id: string }[]) found.add(row.user_id);
  }
  return found;
}

/** Comptes ACTIVE inscrits la veille (Paris), sans push, avec au moins un e-mail activé,
 *  pas déjà servis. Fonction pure côté filtrage : testée avec un faux client. */
export async function runNotifHelpWelcome(
  nowMs: number = Date.now(),
  options: { force?: boolean; dryRun?: boolean; onlyUserId?: string } = {},
  deps: Deps = {}
): Promise<NotifHelpResult> {
  const base: NotifHelpResult = { candidates: 0, sent: 0, failed: 0, ...(options.dryRun ? { dryRun: true } : {}) };
  // Comme résultat et relance : pas avant 9h Paris.
  if (!options.force && nowMs < Date.parse(recapBoundaryIso(parisDateKey(nowMs)))) {
    return { ...base, skipped: "avant 9h (Paris)" };
  }
  const { client, send, address } = resolve(deps);

  const yesterday = parisDateKey(nowMs - 24 * 60 * 60 * 1000);
  const { startIso, endIsoExclusive } = parisDayBoundsUtc(yesterday);
  let query = client
    .from("users")
    .select(USER_COLUMNS)
    .eq("status", "ACTIVE")
    .gte("created_at", startIso)
    .lt("created_at", endIsoExclusive);
  if (options.onlyUserId) query = query.eq("id", options.onlyUserId);
  const { data: usersData, error } = await query;
  if (error) throw new Error(`Lecture des inscrits de la veille : ${error.message}`);
  const users = ((usersData ?? []) as UserRow[]).filter(hasAnyMailEnabled);
  if (users.length === 0) return base;

  const ids = users.map((user) => user.id);
  const [withPush, { data: loggedData }] = await Promise.all([
    idsWithPush(client, ids),
    client.from("notif_help_email_log").select("user_id").eq("kind", "WELCOME").in("user_id", ids),
  ]);
  const logged = new Set(((loggedData ?? []) as { user_id: string }[]).map((row) => row.user_id));
  const targets = users.filter((user) => !withPush.has(user.id) && !logged.has(user.id));

  let sent = 0;
  let failed = 0;
  const preview: string[] = [];
  for (const user of targets) {
    const to = await address(user.id);
    if (!to) continue;
    const content = notifHelpEmail({
      pseudo: user.pseudo,
      appUrl: `${siteUrl()}/home`,
      unsubscribeUrl: options.dryRun ? "" : unsubscribeUrl(user.id, scopeOf(user)),
    });
    if (options.dryRun) {
      sent += 1;
      if (preview.length < PREVIEW_SIZE) preview.push(`${user.pseudo} : ${content.subject}`);
      continue;
    }
    const { error: reserveError } = await client.from("notif_help_email_log").insert({ user_id: user.id, kind: "WELCOME" });
    // Violation d'unicité : déjà servi par un autre passage.
    if (reserveError) continue;
    try {
      const providerId = await send({ to, ...content }, { userId: user.id, scope: scopeOf(user) });
      await client.from("notif_help_email_log").update({ provider_id: providerId }).eq("user_id", user.id).eq("kind", "WELCOME");
      sent += 1;
    } catch (sendError) {
      console.error("runNotifHelpWelcome : envoi en échec —", sendError instanceof Error ? sendError.message : sendError);
      await client.from("notif_help_email_log").delete().eq("user_id", user.id).eq("kind", "WELCOME");
      failed += 1;
    }
  }
  return { ...base, candidates: targets.length, sent, failed, ...(options.dryRun ? { preview } : {}) };
}

export type ChatEmailInput = {
  recipientId: string;
  authorPseudo: string;
  /** Aperçu déjà tronqué. */
  preview: string;
  /** Pour le lien vers le fil privé. */
  peerId: string;
  /** Réponse de l'équipe au joueur : préférence et désinscription « chat ». */
  teamReply?: boolean;
};

/** Mail « X t'a écrit » : l'appelant a déjà vérifié que le destinataire n'a aucun
 *  abonnement push. Renvoie true si un mail est parti. Peut lever : l'appelant
 *  (notifyDirect) l'isole pour ne pas bloquer l'envoi du message. */
export async function sendChatMessageEmail(input: ChatEmailInput, nowMs: number = Date.now(), deps: Deps = {}): Promise<boolean> {
  const { client, send, address } = resolve(deps);
  const { data: userData } = await client
    .from("users")
    .select(`${USER_COLUMNS}, email_chat_enabled`)
    .eq("id", input.recipientId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  const user = userData as (UserRow & { email_chat_enabled: boolean }) | null;
  if (!user || !(input.teamReply ? user.email_chat_enabled : hasAnyMailEnabled(user))) return false;
  const scope = input.teamReply ? "chat" : scopeOf(user);

  const sinceIso = new Date(nowMs - CHAT_MIN_GAP_MS).toISOString();
  const { data: recent } = await client
    .from("notif_help_email_log")
    .select("id")
    .eq("user_id", user.id)
    .eq("kind", "CHAT")
    .gte("sent_at", sinceIso)
    .limit(1);
  if (((recent ?? []) as unknown[]).length > 0) return false;

  const to = await address(user.id);
  if (!to) return false;

  const sentAt = new Date(nowMs).toISOString();
  const { error: reserveError } = await client
    .from("notif_help_email_log")
    .insert({ user_id: user.id, kind: "CHAT", sent_at: sentAt });
  if (reserveError) return false;
  try {
    const content = chatMessageEmail({
      pseudo: user.pseudo,
      authorPseudo: input.authorPseudo,
      preview: input.preview,
      chatUrl: `${siteUrl()}/chat?canal=dm-${input.peerId}`,
      unsubscribeUrl: unsubscribeUrl(user.id, scope),
    });
    const providerId = await send({ to, ...content }, { userId: user.id, scope });
    await client.from("notif_help_email_log").update({ provider_id: providerId }).eq("user_id", user.id).eq("kind", "CHAT").eq("sent_at", sentAt);
    return true;
  } catch (error) {
    await client.from("notif_help_email_log").delete().eq("user_id", user.id).eq("kind", "CHAT").eq("sent_at", sentAt);
    throw error;
  }
}
