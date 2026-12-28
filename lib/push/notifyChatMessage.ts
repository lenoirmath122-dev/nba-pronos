import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { sendChatMessageEmail } from "@/lib/email/notifHelp";
import { sendPushToSubscriptions, type PushSubscriptionRow } from "@/lib/push/send";

// Notification push d'un nouveau message de chat (SPEC_CHAT_V0_1.md,
// addendum notifications 27/08/2026). Appelée en direct depuis
// postChatMessageFormAction (lib/actions/chat.ts) -- PAS un cron comme
// lib/reminders/* : le besoin (prévenir vite qu'un message vient d'arriver)
// est intrinsèquement synchrone. Voir lib/supabase/service.ts pour pourquoi
// service_role est légitime ici.
//
// Par défaut, un canal accessible est notifié (décision actée) : cette
// fonction lit les EXCEPTIONS (chat_muted_channels) plutôt qu'une liste
// d'abonnés positive.

const PREVIEW_LENGTH = 140;

type NewChatMessage = {
  scopeType: "GLOBAL" | "LEAGUE" | "DIRECT";
  leagueId: string | null;
  /** Fil privé : le joueur concerné (null hors DIRECT). */
  peerId: string | null;
  authorId: string;
  authorPseudo: string;
  channelLabel: string;
  body: string;
};

function truncate(body: string): string {
  return body.length > PREVIEW_LENGTH ? `${body.slice(0, PREVIEW_LENGTH)}…` : body;
}

/** Ne lève jamais -- une notif ratée ne doit pas faire échouer l'envoi du
 *  message lui-même (appelant : postChatMessageFormAction). */
export async function notifyNewChatMessage(message: NewChatMessage): Promise<void> {
  try {
    await doNotify(message);
  } catch (error) {
    console.error("notifyNewChatMessage: échec non bloquant", error);
  }
}

async function doNotify(message: NewChatMessage): Promise<void> {
  const supabase = getServiceClient();

  if (message.scopeType === "DIRECT") {
    await notifyDirect(supabase, message);
    return;
  }

  // 1. Destinataires potentiels : ACTIVE + préférence PUSH, hors l'auteur --
  //    tout le monde pour Général, les seuls membres pour une ligue.
  let candidateIds: string[];
  if (message.scopeType === "GLOBAL") {
    const { data } = await supabase
      .from("users")
      .select("id")
      .eq("status", "ACTIVE")
      .eq("notification_preference", "PUSH")
      .neq("id", message.authorId);
    candidateIds = (data ?? []).map((r) => r.id as string);
  } else {
    const { data: members } = await supabase
      .from("league_memberships")
      .select("user_id")
      .eq("league_id", message.leagueId!);
    const memberIds = (members ?? []).map((r) => r.user_id as string).filter((id) => id !== message.authorId);
    if (memberIds.length === 0) return;
    const { data } = await supabase
      .from("users")
      .select("id")
      .eq("status", "ACTIVE")
      .eq("notification_preference", "PUSH")
      .in("id", memberIds);
    candidateIds = (data ?? []).map((r) => r.id as string);
  }
  if (candidateIds.length === 0) return;

  // 2. Retire ceux qui ont mis CE canal en sourdine.
  const scopeType = message.scopeType;
  let mutedQuery = supabase
    .from("chat_muted_channels")
    .select("user_id")
    .eq("scope_type", scopeType)
    .in("user_id", candidateIds);
  mutedQuery = scopeType === "GLOBAL" ? mutedQuery.is("league_id", null) : mutedQuery.eq("league_id", message.leagueId!);
  const { data: mutedRows } = await mutedQuery;
  const mutedIds = new Set((mutedRows ?? []).map((r) => r.user_id as string));
  const recipientIds = candidateIds.filter((id) => !mutedIds.has(id));
  if (recipientIds.length === 0) return;

  // 3. Abonnements Push réels (plusieurs appareils possibles par joueur).
  const { data: subsData } = await supabase
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh_key, auth_key")
    .in("user_id", recipientIds);
  const subscriptions = (subsData ?? []) as PushSubscriptionRow[];
  if (subscriptions.length === 0) return;

  const { deadSubscriptionIds } = await sendPushToSubscriptions(subscriptions, {
    title: message.channelLabel,
    body: `${message.authorPseudo} : ${truncate(message.body)}`,
    url: message.scopeType === "GLOBAL" ? "/chat?canal=general" : `/chat?canal=${message.leagueId}`,
  });

  if (deadSubscriptionIds.length > 0) {
    await supabase.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
  }
}

type ServiceClient = ReturnType<typeof getServiceClient>;

/** Fil privé (décision 06/12/2026 : pastille + push, pas de sourdine) :
 *  message d'un admin -> le joueur ; réponse du joueur -> tous les admins.
 *  Les admins reçoivent toujours le push. Le joueur le reçoit si sa préférence
 *  est PUSH ; sans abonnement push (ou avec une autre préférence), la réponse
 *  de l'équipe part par e-mail s'il a `email_chat_enabled`. */
async function notifyDirect(supabase: ServiceClient, message: NewChatMessage): Promise<void> {
  if (!message.peerId) return;
  const authorIsPeer = message.authorId === message.peerId;

  let pushIds: string[];
  let emailIds: string[];
  if (authorIsPeer) {
    const { data } = await supabase.from("users").select("id").eq("role", "ADMIN").eq("status", "ACTIVE");
    pushIds = (data ?? []).map((r) => r.id as string).filter((id) => id !== message.authorId);
    emailIds = pushIds;
  } else {
    const { data } = await supabase
      .from("users")
      .select("id, notification_preference, email_chat_enabled")
      .eq("id", message.peerId)
      .eq("status", "ACTIVE");
    const peers = (data ?? []) as { id: string; notification_preference: string; email_chat_enabled: boolean }[];
    pushIds = peers.filter((p) => p.notification_preference === "PUSH").map((p) => p.id);
    emailIds = peers.filter((p) => p.email_chat_enabled).map((p) => p.id);
  }
  if (pushIds.length === 0 && emailIds.length === 0) return;

  let subscriptions: (PushSubscriptionRow & { user_id: string })[] = [];
  if (pushIds.length > 0) {
    const { data: subsData } = await supabase
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh_key, auth_key")
      .in("user_id", pushIds);
    subscriptions = (subsData ?? []) as (PushSubscriptionRow & { user_id: string })[];
  }

  // Le push d'abord : un abonnement mort (404/410) ne compte pas comme un push,
  // son propriétaire doit recevoir l'e-mail.
  let dead = new Set<string>();
  if (subscriptions.length > 0) {
    try {
      const { deadSubscriptionIds } = await sendPushToSubscriptions(subscriptions, {
        title: authorIsPeer ? `Message privé de ${message.authorPseudo}` : "Message privé",
        body: authorIsPeer ? truncate(message.body) : `${message.authorPseudo} : ${truncate(message.body)}`,
        url: `/chat?canal=dm-${message.peerId}`,
      });
      dead = new Set(deadSubscriptionIds);
      if (deadSubscriptionIds.length > 0) {
        await supabase.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
      }
    } catch (error) {
      console.error("notifyDirect: push en échec non bloquant", error);
    }
  }

  // Sans abonnement push : mail « X t'a écrit » (au plus un par 24 h, non bloquant).
  const withPush = new Set(subscriptions.filter((s) => !dead.has(s.id)).map((s) => s.user_id));
  for (const recipientId of emailIds.filter((id) => !withPush.has(id))) {
    try {
      await sendChatMessageEmail({
        recipientId,
        authorPseudo: message.authorPseudo,
        preview: truncate(message.body),
        peerId: message.peerId,
        teamReply: !authorIsPeer,
      });
    } catch (error) {
      console.error("notifyDirect: mail d'activation en échec non bloquant", error);
    }
  }
}
