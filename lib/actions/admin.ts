"use server";

import { plural } from "@/lib/labels/plural";
import { revalidatePath } from "next/cache";
import { getServerClient } from "@/lib/supabase/server";
import { recomputeCompetition } from "@/lib/scoring/recompute";
import { syncXmasComboForCompetition } from "@/lib/scoring/xmasComboSync";
import { COMMON_TAGS, invalidateCommonData } from "@/lib/cache/commonData";
import { logAdminAction } from "@/lib/actions/audit";
import { toClientError } from "@/lib/actions/errors";

// Bouton « Recalculer » du tableau de bord (SPEC_ECRAN_ADMIN_DASHBOARD_V0_1
// §4/§7, design cible enfin codable — lot 4/4 de T5). Catégorie B AVEC
// recompute (T6a §5.3) : session admin (getServerClient) pour RE-VÉRIFIER
// is_admin() côté serveur, PUIS délègue à recomputeCompetition
// (lib/scoring/recompute.ts, getServiceClient en interne) — jamais de
// service_role directement dans cette action.

export type ActionResult = { success: true } | { success: false; error: string };

export async function recalculateCompetition(): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { success: false, error: "Réservé aux admins." };

  // Pas de sélecteur (§4) : lit la compétition ACTIVE serveur — un client
  // ne choisit jamais la cible d'une opération privilégiée.
  const { data: competition } = await supabase
    .from("competitions")
    .select("id")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string }>();
  if (!competition) return { success: false, error: "Aucune compétition active." };

  try {
    await recomputeCompetition(competition.id);
  } catch (error) {
    return { success: false, error: toClientError("recalculateCompetition", error instanceof Error ? error : { message: String(error) }) };
  }

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "RECALCULATE_COMPETITION",
    targetType: "competition",
    targetId: competition.id,
  });

  revalidatePath("/admin");
  return { success: true };
}

// Bouton « Calculer le combo de Noël » (Christmas Cup, lot 2) : secours si le
// calcul automatique (déclenché au scoring du dernier match du 25/12) a
// échoué, et relance après une correction de score. Idempotent.
export type XmasComboActionResult = { success: true; message: string } | { success: false; error: string };

export async function computeXmasComboAction(): Promise<XmasComboActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { success: false, error: "Réservé aux admins." };

  const { data: competition } = await supabase
    .from("competitions")
    .select("id")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string }>();
  if (!competition) return { success: false, error: "Aucune compétition active." };

  let message: string;
  try {
    const result = await syncXmasComboForCompetition(competition.id);
    if (result.state === "no_series") return { success: false, error: "Pas de journée du 25/12 dans cette compétition." };
    if (result.state === "not_ready") {
      return { success: false, error: `${plural(result.pending, "match du 25/12 pas encore terminé", "matchs du 25/12 pas encore terminés")} : combo non calculé.` };
    }
    message = `Combo calculé : ${plural(result.players, "joueur")}, ${plural(result.totalPoints, "point")} au total${result.removed > 0 ? `, ${plural(result.removed, "retiré")}` : ""}.`;
    invalidateCommonData(COMMON_TAGS.leaderboard);
  } catch (error) {
    return { success: false, error: toClientError("computeXmasCombo", error instanceof Error ? error : { message: String(error) }) };
  }

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "COMPUTE_XMAS_COMBO",
    targetType: "competition",
    targetId: competition.id,
  });

  revalidatePath("/admin");
  return { success: true, message };
}
