"use server";

import { getServerClient } from "@/lib/supabase/server";
import { isNightJournalEnabled } from "@/lib/nightJournal/flag";
import { toNightJournalPayload, type CurrentNightJournalRaw, type NightJournalPayloadData } from "@/lib/nightJournal/view";

// Journal de la nuit côté joueur (Lot 1c). Lecture par la RPC
// `current_night_journal()` (security definer : les tables n'ont aucune policy
// joueur), jetons résolus ici. « Vu » en base par `mark_night_journal_seen`.
// Le drapeau NIGHT_JOURNAL_ENABLED reste la garde : désactivé = rien.

/** Édition courante (ou `editionId` pour l'historique) ; null si rien à montrer. */
export async function getMyNightJournal(editionId?: string): Promise<NightJournalPayloadData | null> {
  if (!isNightJournalEnabled()) return null;
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.rpc("current_night_journal", editionId ? { p_edition: editionId } : {});
  if (error || !data) return null;
  const raw = data as CurrentNightJournalRaw;
  if (!raw.editionId || !raw.content) return null;
  const payload = toNightJournalPayload(raw);
  // Jamais d'ouverture automatique avant le premier résultat du joueur (un
  // nouveau n'y lirait que les autres). Le lien d'une notification et
  // « Revoir » n'utilisent pas `autoShow`.
  if (payload?.view.autoShow) {
    const { data: scored } = await supabase
      .from("match_predictions")
      .select("id")
      .eq("user_id", user.id)
      .not("scored_at", "is", null)
      .limit(1);
    if (!scored?.length) payload.view.autoShow = false;
  }
  return payload;
}

/** Marque l'édition vue pour le joueur de la session (idempotent). */
export async function markNightJournalSeen(editionId: string, source: "auto" | "push" | "email" | "history" = "auto"): Promise<{ success: boolean }> {
  if (!isNightJournalEnabled()) return { success: false };
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false };
  const { data, error } = await supabase.rpc("mark_night_journal_seen", { p_edition: editionId, p_source: source });
  return { success: !error && data === true };
}
