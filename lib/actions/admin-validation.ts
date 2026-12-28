"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getServerClient } from "@/lib/supabase/server";
import { parsePos, queueUrl } from "@/lib/admin/queue";
import { logAdminAction } from "@/lib/actions/audit";
import { recomputeBet } from "@/lib/scoring/recompute";
import type { BetCategory, BetDifficulty } from "@/lib/labels/bets";
import { toClientError } from "@/lib/actions/errors";
import { structureAndScoreBet } from "@/lib/ai/structureAndScoreBet";
import { notCalculableReasonLabel } from "@/lib/labels/notCalculableReason";
import { notifyBetDecision } from "@/lib/push/notifyBetDecision";

// Écriture de la file de validation (SPEC_ECRAN_ADMIN_VALIDATION_V0_1 §4).
// Catégorie B SANS recompute (T6a §5.3) : session admin (getServerClient),
// RLS bets_update_admin = is_admin() — AUCUNE fonction SQL SECURITY DEFINER,
// contrairement à save_bet/request_prediction_correction.

export type ActionResult = { success: true } | { success: false; error: string };

/** Push au joueur, envoyé après la réponse : ne retarde ni n'annule la décision. */
function notifyPlayer(...args: Parameters<typeof notifyBetDecision>): void {
  try {
    after(() => notifyBetDecision(...args));
  } catch (error) {
    console.error("notifyBetDecision non planifiée", error instanceof Error ? error.message : error);
  }
}

// ADMIN = joueur + droits admin (0.2.1) : un admin peut donc soumettre SES
// PROPRES paris. Aucune garde n'empêchait jusqu'ici de les valider/rejeter
// lui-même (trouvé 28/07/2026, GAPS_OUVERTS.md) — même principe que
// « un admin ne peut jamais traiter sa propre requête de correction » (0.2.3),
// jamais étendu à la file de validation normale des paris. Étendu ici par
// symétrie, pas une nouvelle règle produit inventée.
async function assertNotOwnBet(
  supabase: Awaited<ReturnType<typeof getServerClient>>,
  betId: string,
  adminUserId: string
): Promise<string | null> {
  const { data: bet } = await supabase.from("bets").select("user_id").eq("id", betId).maybeSingle<{ user_id: string }>();
  if (bet?.user_id === adminUserId) {
    return "Tu ne peux pas traiter ton propre pari — demande à un autre admin.";
  }
  return null;
}

export async function validateBet(input: {
  betId: string;
  validatedDifficulty: BetDifficulty;
  validatedCategory: BetCategory;
}): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const ownBetError = await assertNotOwnBet(supabase, input.betId, user.id);
  if (ownBetError) return { success: false, error: ownBetError };

  // Re-garde le statut dans le WHERE de l'UPDATE, pas seulement en lecture
  // avant : une condition qui ne matche aucune ligne réussit SANS erreur
  // (piège déjà rencontré, ETAT_ACTUEL §7) — .select().maybeSingle() détecte
  // le cas "déjà traité par un autre admin" entre l'affichage et le clic.
  const { data: updated, error } = await supabase
    .from("bets")
    .update({
      status: "VALIDATED",
      validated_category: input.validatedCategory,
      validated_difficulty: input.validatedDifficulty,
      validated_at: new Date().toISOString(),
      validated_by_admin_id: user.id,
    })
    .eq("id", input.betId)
    .eq("status", "SUBMITTED")
    .select("id")
    .maybeSingle();

  if (error) return { success: false, error: toClientError("validateBet", error) };
  if (!updated) return { success: false, error: "Ce pari a déjà été traité." };

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "VALIDATE_BET",
    targetType: "bet",
    targetId: input.betId,
    after: { validatedCategory: input.validatedCategory, validatedDifficulty: input.validatedDifficulty },
  });
  notifyPlayer(input.betId, "VALIDATED");

  revalidatePath("/admin/validation");
  revalidatePath("/admin");
  return { success: true };
}

export async function rejectBet(input: { betId: string; refusalReason: string }): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const ownBetError = await assertNotOwnBet(supabase, input.betId, user.id);
  if (ownBetError) return { success: false, error: ownBetError };

  const reason = input.refusalReason.trim();
  if (reason.length === 0) return { success: false, error: "Un motif est obligatoire pour refuser un pari." };

  const { data: updated, error } = await supabase
    .from("bets")
    .update({ status: "REJECTED", refusal_reason: reason })
    .eq("id", input.betId)
    .eq("status", "SUBMITTED")
    .select("id")
    .maybeSingle();

  if (error) return { success: false, error: toClientError("rejectBet", error) };
  if (!updated) return { success: false, error: "Ce pari a déjà été traité." };

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "REJECT_BET",
    targetType: "bet",
    targetId: input.betId,
    reason,
  });
  notifyPlayer(input.betId, "REJECTED");

  revalidatePath("/admin/validation");
  revalidatePath("/admin");
  return { success: true };
}

/** Retour à la file de validation, au même rang (`pos`) : la carte suivante s'affiche. */
function validationUrl(formData: FormData, params: Record<string, string> = {}): string {
  return queueUrl("/admin/validation", { pos: parsePos(formData.get("pos")), ...params });
}

/**
 * Variantes `<form action={...}>` NATIVES (aucun JS) : FormData brut, appel
 * de l'action, puis REDIRECTION — l'erreur est portée par l'URL, rendue par
 * la page au rechargement. Même patron que requestBetCorrectionFormAction
 * (lib/actions/bet-corrections.ts).
 */
export async function validateBetFormAction(formData: FormData): Promise<void> {
  const betId = String(formData.get("betId") ?? "");
  const validatedDifficulty = Number(formData.get("validatedDifficulty")) as BetDifficulty;
  const validatedCategory = String(formData.get("validatedCategory") ?? "") as BetCategory;

  const result = await validateBet({ betId, validatedDifficulty, validatedCategory });

  if (!result.success) {
    redirect(validationUrl(formData, { validationError: result.error, betId }));
  }
  redirect(validationUrl(formData));
}

/**
 * Correction admin d'un pari auto-validé par l'IA (Phase 5 Data NBA,
 * 21/08/2026) -- pas de mécanisme équivalent existant (le système de
 * demande de correction est déclenché par le joueur, et ne couvre pas le
 * cas "réviser la difficulté d'un pari qui reste VALIDATED", vérifié avant
 * d'écrire ceci). Ne touche QUE `validated_difficulty` -- `is_calculable`
 * reste true (trace que ce pari a été calculé), la proba/le contexte
 * structuré restent inchangés (ce sont des FAITS constatés par l'IA à la
 * soumission, pas un jugement à corriger). recomputeBet() systématique :
 * le pari peut déjà être résolu (WON/LOST), les points doivent refléter la
 * nouvelle difficulté.
 */
export async function overrideAutoValidatedDifficulty(input: {
  betId: string;
  newDifficulty: BetDifficulty;
}): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const ownBetError = await assertNotOwnBet(supabase, input.betId, user.id);
  if (ownBetError) return { success: false, error: ownBetError };

  const { data: updated, error } = await supabase
    .from("bets")
    // Le drapeau vaut aussi quand l'admin confirme la valeur en place : plus de recalcul ensuite.
    .update({ validated_difficulty: input.newDifficulty, difficulty_fixed_by_admin: true })
    .eq("id", input.betId)
    .eq("is_calculable", true)
    .is("validated_by_admin_id", null)
    .select("id")
    .maybeSingle();

  if (error) return { success: false, error: toClientError("overrideAutoValidatedDifficulty", error) };
  if (!updated) return { success: false, error: "Ce pari n'est plus un pari auto-validé corrigeable." };

  await recomputeBet(input.betId);

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "OVERRIDE_AUTO_VALIDATED_DIFFICULTY",
    targetType: "bet",
    targetId: input.betId,
    after: { newDifficulty: input.newDifficulty },
  });
  notifyPlayer(input.betId, "REVALUED", { onlyBeforeKickoff: true });

  revalidatePath("/admin/validation");
  revalidatePath("/admin");
  return { success: true };
}

export async function overrideAutoValidatedDifficultyFormAction(formData: FormData): Promise<void> {
  const betId = String(formData.get("betId") ?? "");
  const newDifficulty = Number(formData.get("newDifficulty")) as BetDifficulty;

  const result = await overrideAutoValidatedDifficulty({ betId, newDifficulty });

  if (!result.success) {
    redirect(`/admin/validation?validationError=${encodeURIComponent(result.error)}&betId=${betId}`);
  }
  redirect("/admin/validation");
}

export async function rejectBetFormAction(formData: FormData): Promise<void> {
  const betId = String(formData.get("betId") ?? "");
  const refusalReason = String(formData.get("refusalReason") ?? "");

  const result = await rejectBet({ betId, refusalReason });

  if (!result.success) {
    redirect(validationUrl(formData, { validationError: result.error, betId }));
  }
  redirect(validationUrl(formData));
}

export type RestructureResult =
  | {
      success: true;
      validated: boolean;
      reason: string | null;
      description: string;
      difficulty: number | null;
      proba: number | null;
    }
  | { success: false; error: string };

/**
 * « Relancer l'IA » (14/12/2026) : rejoue la structuration d'un pari resté
 * SUBMITTED, par exemple après une panne (motif AI_UNAVAILABLE). Même chemin
 * que la soumission du joueur (structureAndScoreBet), avec la session admin :
 * update_bet_structuration accepte un admin depuis la migration
 * 20261216100000. Les confirmations joueur (joueur hors match, pari vague)
 * sont forcées, sinon rien ne serait écrit. Si l'IA calcule une proba, le
 * pari passe VALIDATED (auto-validation, comme à la soumission) ; sinon il
 * reste dans la file avec un diagnostic à jour.
 */
export async function restructureBet(betId: string): Promise<RestructureResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { success: false, error: "Réservé aux admins." };

  const { data: bet } = await supabase
    .from("bets")
    .select("description, series_id, scope, match_id, status")
    .eq("id", betId)
    .maybeSingle<{
      description: string | null;
      series_id: string;
      scope: "MATCH" | "SERIES";
      match_id: string | null;
      status: string;
    }>();
  if (!bet) return { success: false, error: "Pari introuvable." };
  if (bet.status !== "SUBMITTED") return { success: false, error: "Ce pari a déjà été traité." };
  if (!bet.description) return { success: false, error: "Ce pari n'a pas d'énoncé." };

  await structureAndScoreBet(betId, bet.description, bet.series_id, bet.scope, bet.match_id, {
    confirmPlayerNotInMatch: true,
    confirmVagueBet: true,
  });

  const { data: updated } = await supabase
    .from("bets")
    .select("status, calculability_diagnosis, validated_difficulty, calculated_proba")
    .eq("id", betId)
    .maybeSingle<{
      status: string;
      calculability_diagnosis: { reason?: string } | null;
      validated_difficulty: number | null;
      calculated_proba: number | null;
    }>();
  const validated = updated?.status === "VALIDATED";
  const reason = validated ? null : (updated?.calculability_diagnosis?.reason ?? null);

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "RESTRUCTURE_BET",
    targetType: "bet",
    targetId: betId,
    after: { status: updated?.status ?? null, reason },
  });
  if (validated) notifyPlayer(betId, "VALIDATED", { onlyBeforeKickoff: true });

  revalidatePath("/admin/validation");
  revalidatePath("/admin");
  return {
    success: true,
    validated,
    reason,
    description: bet.description,
    difficulty: updated?.validated_difficulty ?? null,
    proba: updated?.calculated_proba ?? null,
  };
}

export async function restructureBetFormAction(formData: FormData): Promise<void> {
  const betId = String(formData.get("betId") ?? "");
  const result = await restructureBet(betId);

  if (!result.success) {
    redirect(validationUrl(formData, { validationError: result.error, betId }));
  }
  // Succès : le pari quitte la file, le message s'affiche en haut de page.
  if (result.validated) {
    const short = result.description.length > 60 ? `${result.description.slice(0, 57)}…` : result.description;
    const details = [
      result.difficulty !== null ? `difficulté ${result.difficulty}` : null,
      result.proba !== null ? `proba ${Math.round(result.proba * 100)} %` : null,
    ].filter(Boolean);
    const notice = `« ${short} » calculé par l'IA et validé${details.length ? ` (${details.join(", ")})` : ""}.`;
    redirect(validationUrl(formData, { validationNotice: notice, noticeKind: "success" }));
  }
  // Échec : le pari reste dans la file, le message s'affiche sur sa carte.
  const reason = notCalculableReasonLabel(result.reason);
  const notice = `L'IA n'a pas pu calculer ce pari${reason ? ` : ${reason}` : ""}. À valider à la main.`;
  redirect(validationUrl(formData, { validationNotice: notice, noticeKind: "failure", betId }));
}
