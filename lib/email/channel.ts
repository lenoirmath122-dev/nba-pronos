import type { SupabaseClient } from "@supabase/supabase-js";

// Règle « push actif » des e-mails de jeu (chantier NOTIFS_EMAIL). Un joueur a
// le push actif si sa préférence est PUSH ET s'il a au moins un abonnement
// navigateur. Pour un événement que le push couvre déjà, push actif = pas
// d'e-mail (pas de doublon). Une seule définition, utilisée par tous les envois.

const IN_CHUNK = 200;

/** Parmi `userIds`, ceux dont le push est actif. */
export async function hasActivePush(client: SupabaseClient, userIds: string[]): Promise<Set<string>> {
  const active = new Set<string>();
  for (let i = 0; i < userIds.length; i += IN_CHUNK) {
    const chunk = userIds.slice(i, i + IN_CHUNK);
    const [{ data: prefs }, { data: subs }] = await Promise.all([
      client.from("users").select("id").in("id", chunk).eq("notification_preference", "PUSH"),
      client.from("push_subscriptions").select("user_id").in("user_id", chunk),
    ]);
    const subscribed = new Set(((subs ?? []) as { user_id: string }[]).map((row) => row.user_id));
    for (const row of (prefs ?? []) as { id: string }[]) {
      if (subscribed.has(row.id)) active.add(row.id);
    }
  }
  return active;
}

export type PushCoverage = { activePush: boolean; recapEnabled?: boolean };

/** Le push remplace-t-il l'e-mail de résultat ? Seulement si le récap du matin est activé. */
export function resultCoveredByPush({ activePush, recapEnabled }: PushCoverage): boolean {
  return activePush && recapEnabled !== false;
}

/** Le push remplace-t-il le rappel du soir ? `matchesReminder` couvre tout joueur au push actif. */
export function reminderCoveredByPush({ activePush }: PushCoverage): boolean {
  return activePush;
}
