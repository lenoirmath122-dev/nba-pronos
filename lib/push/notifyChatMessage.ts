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
 *  Le joueur suit sa préférence de notification comme pour le reste du chat ;
 *  les admins reçoivent toujours le push. */
async function notifyDirect(supabase: ServiceClient, message: NewChatMessage): Promise<void> {
  if (!message.peerId) return;
  const authorIsPeer = message.authorId === message.peerId;

  let recipientIds: string[];
  if (authorIsPeer) {
    const { data } = await supabase.from("users").select("id").eq("role", "ADMIN").eq("status", "ACTIVE");
    recipientIds = (data ?? []).map((r) => r.id as string).filter((id) => id !== message.authorId);
  } else {
    const { data } = await supabase
      .from("users")
      .select("id")
      .eq("id", message.peerId)
      .eq("status", "ACTIVE")
      .eq("notification_preference", "PUSH");
    recipientIds = (data ?? []).map((r) => r.id as string);
  }
  if (recipientIds.length === 0) return;

  const { data: subsData } = await supabase
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh_key, auth_key")
    .in("user_id", recipientIds);
  const subscriptions = (subsData ?? []) as (PushSubscriptionRow & { user_id: string })[];

  // Sans abonnement push : mail « X t'a écrit » (au plus un par 24 h, non bloquant).
  const withPush = new Set(subscriptions.map((s) => s.user_id));
  for (const recipientId of recipientIds.filter((id) => !withPush.has(id))) {
    try {
      await sendChatMessageEmail({
        recipientId,
        authorPseudo: message.authorPseudo,
        preview: truncate(message.body),
        peerId: message.peerId,
      });
    } catch (error) {
      console.error("notifyDirect: mail d'activation en échec non bloquant", error);
    }
  }
  if (subscriptions.length === 0) return;

  const { deadSubscriptionIds } = await sendPushToSubscriptions(subscriptions, {
    title: authorIsPeer ? `Message privé de ${message.authorPseudo}` : "Message privé",
    body: authorIsPeer ? truncate(message.body) : `${message.authorPseudo} : ${truncate(message.body)}`,
    url: `/chat?canal=dm-${message.peerId}`,
  });

  if (deadSubscriptionIds.length > 0) {
    await supabase.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
  }
}
