import { DEFAULT_CUP_ROUND_WINDOWS } from "@/lib/competitions/settings";
import { proposeCupQuarters, type CupQuartersProposal, type TeamRef } from "@/lib/drafts/cup";
import { getMatchesByDate, type RawMatch } from "@/lib/nba/client";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Détection des 4 quarts de finale de la NBA Cup (chantier bêta Cup,
// 18/11/2026, lot L6). PROPOSITION seulement : le résultat pré-remplit le
// formulaire de création, l'admin vérifie puis confirme (jamais de création
// automatique — un faux positif casserait toute la compétition).
//
// Les quarts réels sont les 04 et 05/12/2026 (jours NY, source nba.com). La
// synchro calendrier n'y voit que 4 jours à l'avance : on interroge donc
// directement ces dates.
export const CUP_QUARTER_NY_DATES = DEFAULT_CUP_ROUND_WINDOWS.CUP_QUARTERS;

export { proposeCupQuarters, type CupQuartersProposal, type TeamRef };

/** IO : 2 appels Highlightly (un par jour NY). Réservé aux admins, appelé
 *  uniquement sur clic (voir la page de création de compétition). */
export async function detectCupQuarters(): Promise<CupQuartersProposal> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "Tu dois être connecté." };
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { ok: false, reason: "Réservé aux admins." };

  const raw: RawMatch[] = [];
  try {
    for (const date of CUP_QUARTER_NY_DATES) {
      const { data } = await getMatchesByDate(date);
      raw.push(...data);
    }
  } catch {
    return { ok: false, reason: "Highlightly injoignable. Saisis les affiches à la main." };
  }

  const service = getServiceClient();
  const [{ data: mappings }, { data: teams }] = await Promise.all([
    service.from("entity_mappings").select("internal_id, source_ref").eq("entity_type", "TEAM").eq("source_type", "HIGHLIGHTLY"),
    service.from("teams").select("id, conference"),
  ]);
  const conferenceById = new Map((teams ?? []).map((t) => [t.id as string, t.conference as TeamRef["conference"]]));
  const teamByHighlightlyId = new Map<string, TeamRef>();
  for (const m of mappings ?? []) {
    const id = m.internal_id as string;
    teamByHighlightlyId.set(m.source_ref as string, { id, conference: conferenceById.get(id) ?? null });
  }
  return proposeCupQuarters(raw, teamByHighlightlyId);
}
