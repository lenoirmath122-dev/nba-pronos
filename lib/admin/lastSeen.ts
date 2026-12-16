import "server-only";
import { parisDateKey, parisDayBoundsUtc } from "@/lib/dates/paris";
import { getServiceClient } from "@/lib/supabase/service";

// Dernière ouverture de l'appli (table user_last_seen, lisible par l'admin
// seul) : au plus une écriture par joueur et par jour (Paris), la condition
// de touch_user_last_seen faisant foi. supabase-js rend l'erreur sans la lever.

export async function touchLastSeen(userId: string, nowMs = Date.now()): Promise<void> {
  const { startIso } = parisDayBoundsUtc(parisDateKey(nowMs));
  await getServiceClient().rpc("touch_user_last_seen", {
    p_user_id: userId,
    p_now: new Date(nowMs).toISOString(),
    p_day_start: startIso,
  });
}
