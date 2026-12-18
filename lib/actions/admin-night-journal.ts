"use server";

import { revalidatePath } from "next/cache";
import { logAdminAction } from "@/lib/actions/audit";
import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import { getServiceClient } from "@/lib/supabase/service";
import { generateNightJournal } from "@/lib/nightJournal/generate";
import { applyEditionTransition, PUBLISH_ACTIONS, type PublishAction } from "@/lib/nightJournal/publish";
import { applyContentEdit, type ContentEdit } from "@/lib/nightJournal/admin/edit";
import { adminUsers, closedSetOf, readActiveCompetition, readEdition, readUsers } from "@/lib/nightJournal/admin/queries";
import { planSettings, type SettingsPatch } from "@/lib/nightJournal/admin/settings";

// Actions admin du Journal de la nuit (Lot 3). Chacune : session admin
// (`is_admin()`), écriture en service_role (aucune policy d'écriture), statut
// relu et mis à jour de façon conditionnelle, `logAdminAction` (codes et
// compteurs seulement, jamais un texte de joueur), revalidation. Tout passage de
// statut est délégué à `applyEditionTransition` (lib/nightJournal/publish.ts).
// La retouche écrit dans `content`, jamais dans `generated_content`.

export type JournalActionResult = { success: true; message: string } | { success: false; error: string };

const EDITABLE: readonly string[] = ["DRAFT", "BLOCKED", "SCHEDULED", "PUBLISHED"];
const ACTION_LABEL: Record<PublishAction, string> = {
  publish: "Édition publiée.",
  schedule: "Édition programmée.",
  unschedule: "Programmation annulée : l'édition repasse en brouillon.",
  unpublish: "Édition dépubliée : elle repasse en brouillon (les vues sont conservées).",
  archive: "Édition archivée.",
};

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Erreur inconnue.");

function revalidate(editionId?: string): void {
  revalidatePath("/admin/journal");
  if (editionId) revalidatePath(`/admin/journal/${editionId}`);
}

const isoOrNull = (v: unknown): string | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  return typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined;
};

// --- Retouche -----------------------------------------------------------------

export async function saveNightJournalEdit(editionId: string, edit: ContentEdit): Promise<JournalActionResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  try {
    const client = getServiceClient();
    const row = await readEdition(client, editionId);
    if (!row) return { success: false, error: "Édition introuvable." };
    if (!EDITABLE.includes(row.status)) return { success: false, error: "Cette édition ne peut plus être modifiée (génération en cours, remplacée ou archivée)." };
    if (!row.content) return { success: false, error: "Aucun contenu à retoucher." };

    const users = await readUsers(client, [...JSON.stringify(row.content).matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)].map((m) => m[0]));
    const result = applyContentEdit(row.content, edit, adminUsers(users), closedSetOf(users));
    if (!result.ok) return { success: false, error: result.errors.join(" ") };
    if (result.changed.length === 0) return { success: true, message: "Aucune modification." };

    const { data, error } = await client
      .from("night_journal_editions")
      .update({ content: result.content })
      .eq("id", editionId)
      .eq("status", row.status)
      .eq("updated_at", row.updated_at)
      .select("id");
    if (error) return { success: false, error: `Enregistrement impossible : ${error.message}` };
    if (!data || data.length === 0) return { success: false, error: "L'édition a changé entre-temps : recharge la page." };

    await logAdminAction(session.supabase, {
      actorUserId: session.userId,
      action: "NIGHT_JOURNAL_EDIT",
      targetType: "night_journal_edition",
      targetId: editionId,
      after: { changed: result.changed, status: row.status },
    });
    revalidate(editionId);
    return {
      success: true,
      message: row.status === "PUBLISHED" ? "Retouche enregistrée : visible tout de suite par les joueurs." : "Retouche enregistrée. Les champs modifiés sont verrouillés contre la régénération.",
    };
  } catch (e) {
    return { success: false, error: errorMessage(e) };
  }
}

// --- Publication ---------------------------------------------------------------

export type TransitionInput = {
  /** ISO. Requis pour « programmer ». */
  publishAt?: string | null;
  /** ISO. Fin d'affichage facultative (publier / programmer). */
  expiresAt?: string | null;
  /** Publier ou programmer une édition bloquée : décision explicite de l'admin. */
  force?: boolean;
};

export async function transitionNightJournalEdition(editionId: string, action: PublishAction, input: TransitionInput = {}): Promise<JournalActionResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  if (!(PUBLISH_ACTIONS as readonly string[]).includes(action)) return { success: false, error: "Action inconnue." };
  try {
    const expiresAt = isoOrNull(input.expiresAt);
    const publishAt = isoOrNull(input.publishAt);
    if (input.expiresAt && expiresAt === undefined) return { success: false, error: "Date de fin d'affichage invalide." };
    if (input.publishAt && publishAt === undefined) return { success: false, error: "Date de publication invalide." };

    const result = await applyEditionTransition(
      editionId,
      action,
      { nowMs: Date.now(), by: session.userId, publishAt: publishAt ?? undefined, expiresAt, force: input.force === true },
      { client: getServiceClient() },
    );
    if (!result.ok) return { success: false, error: result.conflict ? "Le statut a changé entre-temps : recharge la page." : `Impossible : ${result.reason}.` };

    await logAdminAction(session.supabase, {
      actorUserId: session.userId,
      action: `NIGHT_JOURNAL_${action.toUpperCase()}`,
      targetType: "night_journal_edition",
      targetId: editionId,
      before: { status: result.from },
      after: { status: result.to, forced: input.force === true, publishAt: publishAt ?? null, expiresAt: expiresAt ?? null },
    });
    revalidate(editionId);
    return { success: true, message: ACTION_LABEL[action] };
  } catch (e) {
    return { success: false, error: errorMessage(e) };
  }
}

// --- Régénération (appel IA réel) -------------------------------------------------

/**
 * Régénère l'édition (nouvelle version, l'ancienne passe en « remplacée »).
 * Appel IA payant : l'interface demande une confirmation, le serveur exige
 * `confirmed`. Refusée si l'édition est publiée ou programmée.
 */
export async function regenerateNightJournal(editionId: string, confirmed: boolean): Promise<JournalActionResult & { editionId?: string }> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  if (confirmed !== true) return { success: false, error: "Confirmation requise : la régénération est un appel IA payant." };
  try {
    const client = getServiceClient();
    const row = await readEdition(client, editionId);
    if (!row) return { success: false, error: "Édition introuvable." };
    if (row.status === "PUBLISHED") return { success: false, error: "Édition publiée : dépublie-la d'abord, puis régénère." };
    if (row.status === "SCHEDULED") return { success: false, error: "Édition programmée : annule la programmation d'abord." };
    if (row.status !== "DRAFT" && row.status !== "BLOCKED") return { success: false, error: "Seule la dernière version d'un brouillon ou d'une édition bloquée peut être régénérée." };
    const competition = await readActiveCompetition(client);
    if (!competition || competition.id !== row.competition_id) return { success: false, error: "L'édition n'appartient pas à la compétition active." };

    const result = await generateNightJournal(row.recap_date, Date.now(), { regenerate: true });
    if (result.action === "failed") return { success: false, error: `Régénération échouée : ${result.reason}` };
    if (result.action === "skipped") return { success: false, error: `Régénération non lancée : ${result.reason}.` };

    await logAdminAction(session.supabase, {
      actorUserId: session.userId,
      action: "NIGHT_JOURNAL_REGENERATE",
      targetType: "night_journal_edition",
      targetId: result.editionId,
      before: { editionId, status: row.status, version: row.version },
      after: { version: result.version, status: result.status, fallbacks: result.fallbacks, costUsd: result.costUsd },
    });
    revalidate(editionId);
    revalidate(result.editionId);
    return { success: true, message: `Version ${result.version} générée (${result.status === "BLOCKED" ? "bloquée" : "brouillon"}, ${result.fallbacks} texte(s) de repli, ${result.costUsd.toFixed(3)} $).`, editionId: result.editionId };
  } catch (e) {
    return { success: false, error: errorMessage(e) };
  }
}

// --- Réglages -------------------------------------------------------------------

/** Interrupteur, thème et publication automatique de la compétition active. Les autres clés du jsonb sont conservées. */
export async function saveNightJournalSettings(patch: SettingsPatch): Promise<JournalActionResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  try {
    const client = getServiceClient();
    const { data: current, error: readError } = await client
      .from("competitions")
      .select("id, night_journal, theme_key, night_journal_settings")
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (readError) return { success: false, error: `Lecture impossible (migration 20261223100000 poussée ?) : ${readError.message}` };
    if (!current) return { success: false, error: "Aucune compétition active." };

    const plan = planSettings(current, patch);
    if (!plan.ok) return { success: false, error: plan.error };
    if (Object.keys(plan.columns).length === 0) return { success: true, message: "Aucun changement." };

    const { error } = await client.from("competitions").update(plan.columns).eq("id", current.id);
    if (error) return { success: false, error: `Enregistrement impossible : ${error.message}` };

    await logAdminAction(session.supabase, {
      actorUserId: session.userId,
      action: "NIGHT_JOURNAL_SETTINGS",
      targetType: "competition",
      targetId: String(current.id),
      before: { night_journal: current.night_journal, theme_key: current.theme_key, autoPublish: (current.night_journal_settings as { autoPublish?: unknown } | null)?.autoPublish === true },
      after: { changed: Object.keys(plan.columns) },
    });
    revalidate();
    return { success: true, message: "Réglages enregistrés." };
  } catch (e) {
    return { success: false, error: errorMessage(e) };
  }
}
