import "server-only";
import { parisDateKey, parisDayBoundsUtc } from "@/lib/dates/paris";
import { getServiceClient } from "@/lib/supabase/service";

// users.last_seen_at : au plus une écriture par joueur et par jour (Paris), le
// filtre SQL faisant foi. Sans effet tant que la colonne n'existe pas
// (supabase-js rend l'erreur sans la lever).

export async function touchLastSeen(userId: string, nowMs = Date.now()): Promise<void> {
  const { startIso } = parisDayBoundsUtc(parisDateKey(nowMs));
  await getServiceClient()
    .from("users")
    .update({ last_seen_at: new Date(nowMs).toISOString() })
    .eq("id", userId)
    .or(`last_seen_at.is.null,last_seen_at.lt.${startIso}`);
}
