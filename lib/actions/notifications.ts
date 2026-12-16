"use server";

import { revalidatePath } from "next/cache";
import { getServerClient } from "@/lib/supabase/server";
import { toClientError } from "@/lib/actions/errors";
import { emailPreferenceInput, emailPreferenceUpdate, type EmailCategory } from "@/lib/email/preferences";

// Server actions du réglage "Rappels" (Profil, backlog "Rappels ciblés").
// Contrairement aux autres actions de lib/actions/profile.ts (formulaires
// natifs SANS JS, redirection), celles-ci sont appelées PROGRAMMATIQUEMENT
// depuis components/profile/NotificationSettings.tsx ("use client") — la
// permission navigateur + l'abonnement Push doivent se faire côté client
// AVANT l'écriture serveur, donc un simple <form action> ne suffit pas ici.
// Retournent un résultat typé (jamais de redirect) pour un retour inline.

type ActionResult = { success: true } | { success: false; error: string };

export async function updateNotificationPreference(
  preference: "NONE" | "PUSH" | "EMAIL"
): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Session expirée." };

  const { error } = await supabase
    .from("users")
    .update({ notification_preference: preference })
    .eq("id", user.id);

  if (error) return { success: false, error: toClientError("updateNotificationPreference", error) };

  revalidatePath("/profile/notifications");
  return { success: true };
}

/** Interrupteur « Récaps du matin » (p3-10), indépendant du canal : couper
 *  les récaps garde les rappels de match. */
export async function updateRecapPreference(enabled: boolean): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Session expirée." };

  const { error } = await supabase.from("users").update({ recap_enabled: enabled }).eq("id", user.id);

  if (error) return { success: false, error: toClientError("updateRecapPreference", error) };

  revalidatePath("/profile/notifications");
  return { success: true };
}

/** Interrupteurs e-mail : rappels, résultats, chat, nouvelles compétitions. Le joueur
 *  ne modifie que sa propre ligne (id = session, RLS en plus). Coupables aussi sans
 *  connexion via le lien de désinscription. */
export async function updateEmailPreference(category: EmailCategory, enabled: boolean): Promise<ActionResult> {
  const parsed = emailPreferenceInput.safeParse({ category, enabled });
  if (!parsed.success) return { success: false, error: "Réglage inconnu." };

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Session expirée." };

  const { error } = await supabase
    .from("users")
    .update(emailPreferenceUpdate(parsed.data.category, parsed.data.enabled))
    .eq("id", user.id);

  if (error) return { success: false, error: toClientError("updateEmailPreference", error) };

  revalidatePath("/profile/notifications");
  return { success: true };
}

/** Interrupteur « Ne pas me citer dans la popup hebdo » (lot 5). Rétroactif :
 *  les mentions sont résolues à l'affichage (« un joueur discret »). */
export async function updatePopupMentionsOptOut(optOut: boolean): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Session expirée." };

  const { error } = await supabase.from("users").update({ popup_mentions_opt_out: optOut }).eq("id", user.id);

  if (error) return { success: false, error: toClientError("updatePopupMentionsOptOut", error) };

  revalidatePath("/profile/notifications");
  return { success: true };
}

type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export async function savePushSubscription(subscription: PushSubscriptionInput): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Session expirée." };

  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: user.id,
      endpoint: subscription.endpoint,
      p256dh_key: subscription.keys.p256dh,
      auth_key: subscription.keys.auth,
    },
    { onConflict: "user_id,endpoint" }
  );

  if (error) return { success: false, error: toClientError("savePushSubscription", error) };
  return { success: true };
}

export async function deletePushSubscription(endpoint: string): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Session expirée." };

  const { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("user_id", user.id)
    .eq("endpoint", endpoint);

  if (error) return { success: false, error: toClientError("deletePushSubscription", error) };
  return { success: true };
}

/** L'app s'est ouverte sur un appareil dont l'abonnement est toujours le même :
 *  on note la date et la version du service worker (mesure d'adoption,
 *  chantier NOTIFS_ADMIN). La RLS limite aux lignes du joueur. */
export async function touchPushSubscription(endpoint: string, swVersion: string | null): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Session expirée." };

  const { error } = await supabase
    .from("push_subscriptions")
    .update({ last_seen_at: new Date().toISOString(), sw_version: swVersion?.slice(0, 20) ?? null })
    .eq("user_id", user.id)
    .eq("endpoint", endpoint);

  if (error) return { success: false, error: toClientError("touchPushSubscription", error) };
  return { success: true };
}
