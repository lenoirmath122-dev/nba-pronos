"use server";

import { revalidatePath } from "next/cache";
import { getServerClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/actions/audit";
import { assignRanks } from "@/lib/scoring/ranking";
import { computeSuperlatives } from "@/lib/scoring/superlatives";
import { toClientError } from "@/lib/actions/errors";
import { runLeaderboardSnapshot } from "@/lib/snapshots/leaderboardSnapshot";
import { runWeeklyFreeze, type WeeklyFreezeResult } from "@/lib/weekly/freezeWeek";
import { runWeeklyRecapSend, type WeeklySendResult } from "@/lib/weekly/sendWeeklyRecap";
import { deadlineFrom } from "@/lib/weeklyPopup/config";
import { ensureNote, ensureWeeklyPopupDraft } from "@/lib/weeklyPopup/ensure";

// Écriture de la Gestion des compétitions (SPEC_ECRAN_ADMIN_COMPETITIONS_V0_1
// §4) : clôture et réglages. La création passe par les brouillons
// (lib/actions/admin-drafts.ts, fonction SQL launch_competition).

export type ActionResult = { success: true } | { success: false; error: string };

type ArchiveScoreRow = {
  user_id: string;
  total_points: number;
  matches_points: number;
  margin_bonus_points: number;
  bracket_points: number;
  bets_points: number;
  correct_match_winners: number;
  exact_margins: number;
};

// Clôture et archivage (SPEC_ECRAN_ADMIN_COMPETITIONS_V0_1 §9, lot 3/3) —
// décision produite 0.2.9/decisions_multi_competitions_historique §3 :
// 1. instantané FIGÉ du classement final dans competition_archives (RLS
//    archives_insert = is_admin(), session admin normale, pas de
//    service_role) ; 2. `status` passe à ARCHIVED — ça SEUL libère le slot
//    `uniq_one_active_competition`, AUCUNE donnée n'est supprimée (series/
//    matches/predictions/brackets/bets restent en base, competition_id les
//    rattache pour toujours — nécessaire à un futur historique joueur,
//    GAPS_OUVERTS.md). Même départage de rang que le classement live
//    (lib/scoring/ranking.ts) : l'archive doit geler exactement ce que le
//    classement affichait juste avant la clôture.
export async function closeCompetition(competitionId: string): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { success: false, error: "Réservé aux admins." };

  const { data: scores } = await supabase
    .from("user_scores")
    .select(
      "user_id, total_points, matches_points, margin_bonus_points, bracket_points, bets_points, correct_match_winners, exact_margins"
    )
    .eq("competition_id", competitionId);
  const scoreRows = (scores ?? []) as ArchiveScoreRow[];

  if (scoreRows.length > 0) {
    const userIds = scoreRows.map((row) => row.user_id);
    const { data: profiles } = await supabase.from("users").select("id, pseudo").in("id", userIds);
    const pseudoById = new Map((profiles ?? []).map((p) => [p.id as string, p.pseudo as string]));
    const ranks = assignRanks(scoreRows);

    const archiveRows = scoreRows.map((row) => ({
      competition_id: competitionId,
      user_id: row.user_id,
      pseudo_snapshot: pseudoById.get(row.user_id) ?? "—",
      rank: ranks.get(row.user_id)!,
      total_points: row.total_points,
      matches_points: row.matches_points,
      margin_bonus_points: row.margin_bonus_points,
      bracket_points: row.bracket_points,
      bets_points: row.bets_points,
      correct_match_winners: row.correct_match_winners,
      exact_margins: row.exact_margins,
    }));

    const { error: archiveErr } = await supabase.from("competition_archives").insert(archiveRows);
    if (archiveErr) return { success: false, error: toClientError("closeCompetition/archive", archiveErr) };

    // Superlatifs (BACKLOG_V1.md « Fun / esprit ligue entre potes »), figés
    // dans la MÊME clôture que l'archive — jamais recalculés après coup.
    const superlativeRows = await computeSuperlatives(supabase, competitionId, scoreRows, ranks, pseudoById);
    if (superlativeRows.length > 0) {
      const { error: superlativesErr } = await supabase
        .from("competition_superlatives")
        .insert(superlativeRows);
      if (superlativesErr) return { success: false, error: toClientError("closeCompetition/superlatives", superlativesErr) };
    }
  }

  const { data: closed, error: closeErr } = await supabase
    .from("competitions")
    // archived_at : colonne posée dès le schéma initial (T1) mais jamais
    // écrite jusqu'ici (trouvé en construisant l'écran Historique, qui en a
    // besoin pour trier/dater les compétitions closes) — corrigé au passage.
    .update({ status: "ARCHIVED", archived_at: new Date().toISOString() })
    .eq("id", competitionId)
    .eq("status", "ACTIVE")
    .select("id")
    .maybeSingle();
  if (closeErr) return { success: false, error: toClientError("closeCompetition", closeErr) };
  if (!closed) return { success: false, error: "Cette compétition est déjà clôturée." };

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "CLOSE_COMPETITION",
    targetType: "competition",
    targetId: competitionId,
    after: { archivedPlayerCount: scoreRows.length },
  });

  revalidatePath("/admin/competitions");
  revalidatePath("/admin/competitions/results");
  revalidatePath("/leaderboard");
  revalidatePath("/bracket");
  revalidatePath("/home");
  revalidatePath("/play");

  return { success: true };
}

export type FreezeWeekActionResult = { success: true; message: string } | { success: false; error: string };

const frenchDate = (dateKey: string) => `${dateKey.slice(8, 10)}/${dateKey.slice(5, 7)}`;

function describeFreeze(result: WeeklyFreezeResult): FreezeWeekActionResult {
  if (result.frozen) {
    const count = result.champions ?? 0;
    const who = count === 0 ? "aucun champion (meilleur total à 0 ou moins)" : count === 1 ? "1 champion" : `${count} co-champions`;
    const notes = [
      result.endLate ? "fin prise sur un snapshot en retard" : null,
      result.baselineLate ? "départ pris sur un snapshot plus ancien que prévu" : null,
      result.tiebreakAvailable === false ? "départage indisponible (classement aux points seuls)" : null,
    ].filter(Boolean);
    return {
      success: true,
      message: `Semaine du ${frenchDate(result.startSnapshotDate!)} au ${frenchDate(result.endSnapshotDate!)} figée : ${who}.${notes.length > 0 ? ` Attention : ${notes.join(" ; ")}.` : ""}`,
    };
  }
  if (result.skipped === "déjà figé") {
    return { success: true, message: `La semaine se terminant le ${frenchDate(result.weekEnd!)} est déjà figée.` };
  }
  return { success: false, error: `Rien n'a été figé : ${result.skipped ?? "raison inconnue"}.` };
}

// Bouton « Figer la semaine » (classement hebdo, lot 1) : complète le cron
// (idempotent, même fonction). Prend d'abord le snapshot du jour si besoin (la
// garde des 10h reste active : avant 9h Paris, rien n'est figé). L'envoi du
// récap hebdo n'en fait PAS partie : geste séparé, `sendWeeklyRecap`.
export async function freezeWeeklyRanking(): Promise<FreezeWeekActionResult> {
  // Début de l'action : la durée maximale de la page (300 s) compte depuis ici.
  const actionStartMs = Date.now();
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { success: false, error: "Réservé aux admins." };

  let result: WeeklyFreezeResult;
  try {
    const now = Date.now();
    await runLeaderboardSnapshot(now);
    result = await runWeeklyFreeze(now, { frozenBy: "ADMIN" });
  } catch (error) {
    // Action réservée aux admins : le message brut (migration non poussée,
    // etc.) est plus utile que le message générique.
    return { success: false, error: error instanceof Error ? error.message : "Erreur inconnue." };
  }

  if (result.frozen) {
    const { data: active } = await supabase
      .from("competitions")
      .select("id")
      .eq("status", "ACTIVE")
      .maybeSingle<{ id: string }>();
    if (active) {
      await logAdminAction(supabase, {
        actorUserId: user.id,
        action: "FREEZE_WEEKLY_RANKING",
        targetType: "competition",
        targetId: active.id,
        after: { ...result },
      });
    }
    revalidatePath("/admin/competitions");
    revalidatePath("/leaderboard");
    revalidatePath("/home");
    revalidatePath("/profile");
  }

  // Popup hebdo (lot 5) : assure le brouillon de la semaine, y compris quand
  // elle était déjà figée (répare un figement antérieur). Jamais bloquant :
  // le figement est fait, la génération part dans after() et son issue est
  // écrite dans la ligne.
  let popupNote = "";
  if (result.frozen || result.skipped === "déjà figé") {
    try {
      const ensured = await ensureWeeklyPopupDraft(Date.now(), {
        trigger: "ADMIN_FREEZE",
        deadlineMs: deadlineFrom(actionStartMs),
      });
      popupNote = ensureNote(ensured);
    } catch {
      popupNote = " Popup : préparation impossible (voir les logs).";
    }
  }

  const described = describeFreeze(result);
  return described.success ? { ...described, message: `${described.message}${popupNote}` } : described;
}

// Bouton « Envoyer le récap hebdo » (classement hebdo, lot 3) : push du
// champion figé de la dernière semaine close, 100 % manuel. Idempotent par
// joueur (`recap_log`) : relancer ne sert que ceux qui n'ont pas été servis.
// `test: true` = essai envoyé au seul admin appelant, rien n'est réservé ni
// figé (n'accepte aucune autre cible venant du client).
export async function sendWeeklyRecap(options: { test?: boolean } = {}): Promise<FreezeWeekActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Tu dois être connecté." };

  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { success: false, error: "Réservé aux admins." };

  let result: WeeklySendResult;
  try {
    result = await runWeeklyRecapSend(Date.now(), options.test ? { onlyUserId: user.id } : {});
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Erreur inconnue." };
  }

  if (!result.sent) {
    const hint =
      result.skipped === "semaine non figée"
        ? " Fige d'abord la semaine."
        : result.skipped === "popup non publiée"
          ? " Publie d'abord la popup ou écarte-la, dans « Popup hebdo »."
          : "";
    return { success: false, error: `Rien n'a été envoyé : ${result.skipped ?? "raison inconnue"}.${hint}` };
  }

  if (result.test) {
    const where = result.preview ? " (semaine non figée : champion calculé en aperçu)" : "";
    return {
      success: true,
      message:
        result.notified > 0
          ? `Essai envoyé à ton compte${where}. Rien n'est réservé : l'envoi réel reste possible.`
          : "Essai non envoyé : ton compte n'a pas d'abonnement push actif (ou le récap du matin est désactivé).",
    };
  }

  const { data: active } = await supabase
    .from("competitions")
    .select("id")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string }>();
  if (active) {
    await logAdminAction(supabase, {
      actorUserId: user.id,
      action: "SEND_WEEKLY_RECAP",
      targetType: "competition",
      targetId: active.id,
      after: { ...result },
    });
  }

  const extras = [
    result.alreadySent > 0 ? `${result.alreadySent} déjà servi${result.alreadySent > 1 ? "s" : ""}` : null,
    result.noSubscription > 0 ? `${result.noSubscription} sans abonnement push` : null,
  ].filter(Boolean);
  return {
    success: true,
    message: `Récap de la semaine du ${frenchDate(result.weekEnd!)} envoyé à ${result.notified} joueur${result.notified > 1 ? "s" : ""}${extras.length > 0 ? ` (${extras.join(", ")})` : ""}.`,
  };
}

// Interrupteur `competitions.weekly_ranking` (session admin : policy
// competitions_update = is_admin()). Variante `<form action>` native.
export async function setWeeklyRankingFormAction(formData: FormData): Promise<void> {
  const competitionId = String(formData.get("competition_id") ?? "");
  const enabled = formData.get("enabled") === "1";

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin || competitionId.length === 0) return;

  const { data: updated, error } = await supabase
    .from("competitions")
    .update({ weekly_ranking: enabled })
    .eq("id", competitionId)
    .eq("status", "ACTIVE")
    .select("id")
    .maybeSingle<{ id: string }>();
  // Erreur (migration absente) ou aucune ligne (plus ACTIVE) : rien n'a changé,
  // pas d'audit ; la page se rafraîchit et montre l'état réel.
  if (error || !updated) {
    revalidatePath("/admin/competitions");
    return;
  }

  await logAdminAction(supabase, {
    actorUserId: user.id,
    action: "SET_WEEKLY_RANKING",
    targetType: "competition",
    targetId: competitionId,
    after: { weeklyRanking: enabled },
  });
  revalidatePath("/admin/competitions");
  revalidatePath("/leaderboard");
}
