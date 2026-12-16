"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logAdminAction } from "@/lib/actions/audit";
import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import {
  broadcastContentSchema,
  broadcastFormSchema,
  needsDoubleConfirmation,
  normalizeInternalUrl,
  type BroadcastForm,
  type PreviewCounts,
} from "@/lib/admin-notify";
import { SCHEDULE_MAX_DAYS } from "@/lib/admin-notify/config";
import { executeBroadcast, previewAudience, type BroadcastCounts, type BroadcastRow } from "@/lib/admin-notify/run";
import { parisDateTimeLabel, parisLocalToUtcIso } from "@/lib/dates/paris";
import { siteUrl } from "@/lib/email/send";
import { getServiceClient } from "@/lib/supabase/service";

// Actions des notifications admin (chantier NOTIFS_ADMIN). Chacune : session
// admin, écriture en service_role (aucune policy sur les tables admin_*),
// `logAdminAction` avec des codes et des compteurs, jamais un texte.

export type NotifyResult = { success: true; message: string } | { success: false; error: string };
export type NotifyPreview = { success: true; counts: PreviewCounts } | { success: false; error: string };

const PAGE_PATH = "/admin/notifications";
const failure = (error: string) => ({ success: false as const, error });

function crashed(what: string, error: unknown) {
  console.error(`${what} :`, error instanceof Error ? error.message : error);
  return failure("Une erreur est survenue (migration 20261219090000 poussée ?).");
}

/** Valide le formulaire et ramène le lien à un chemin interne. */
function parseForm(input: BroadcastForm): { form: BroadcastForm } | { error: string } {
  const parsed = broadcastFormSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  const url = normalizeInternalUrl(parsed.data.url, siteUrl());
  if (!url) return { error: "Lien refusé : uniquement une page de Panier Ballon (ex. /play)." };
  return { form: { ...parsed.data, url } };
}

function columns(form: BroadcastForm, adminId: string) {
  return {
    created_by: adminId,
    kind: form.kind,
    title: form.title,
    body: form.body,
    email_body: form.emailBody || null,
    url: form.url,
    target: form.target,
    channels: form.channels,
  };
}

function summary(counts: BroadcastCounts): string {
  const parts = [`${counts.push_sent} push`, `${counts.email_sent} e-mail`];
  if (counts.skipped_optout > 0) parts.push(`${counts.skipped_optout} désinscrit(s)`);
  if (counts.unreachable > 0) parts.push(`${counts.unreachable} injoignable(s)`);
  if (counts.errors > 0) parts.push(`${counts.errors} erreur(s)`);
  return parts.join(", ");
}

export async function previewBroadcast(input: BroadcastForm): Promise<NotifyPreview> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  const parsed = parseForm(input);
  if ("error" in parsed) return failure(parsed.error);
  const { target, kind, channels } = parsed.form;
  try {
    return { success: true, counts: await previewAudience({ client: getServiceClient() }, target, kind, channels) };
  } catch (error) {
    return crashed("previewBroadcast", error);
  }
}

/** Envoi réel à l'admin connecté uniquement (la cible du formulaire est ignorée). */
export async function sendTestBroadcast(input: BroadcastForm): Promise<NotifyResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  const parsed = parseForm({ ...input, target: { type: "users", ids: [session.userId] }, scheduledLocal: "" });
  if ("error" in parsed) return failure(parsed.error);
  try {
    const client = getServiceClient();
    const { data, error } = await client
      .from("admin_broadcasts")
      .insert({ ...columns(parsed.form, session.userId), status: "sending", started_at: new Date().toISOString(), is_test: true })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    const counts = await executeBroadcast({ client }, data as BroadcastRow);
    revalidatePath(PAGE_PATH);
    if (counts.push_sent + counts.email_sent === 0) {
      return failure(
        `Rien n'a été envoyé (${summary(counts)}). Vérifie ton appareil push et tes préférences e-mail pour ce type.`
      );
    }
    return { success: true, message: `Test envoyé à toi seul : ${summary(counts)}.` };
  } catch (error) {
    return crashed("sendTestBroadcast", error);
  }
}

/** Envoi immédiat ou programmé. `confirmed` : seconde confirmation (cible
 *  « tous » ou type « important »). */
export async function sendBroadcast(input: BroadcastForm, confirmed: boolean): Promise<NotifyResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  const parsed = parseForm(input);
  if ("error" in parsed) return failure(parsed.error);
  const { form } = parsed;
  if (needsDoubleConfirmation(form.target, form.kind) && !confirmed) return failure("Coche la case de confirmation.");

  let scheduledAt: string | null = null;
  if (form.scheduledLocal) {
    scheduledAt = parisLocalToUtcIso(form.scheduledLocal);
    const delay = Date.parse(scheduledAt) - Date.now();
    if (!(delay > 0)) return failure("La date de programmation est passée.");
    if (delay > SCHEDULE_MAX_DAYS * 24 * 60 * 60 * 1000) return failure(`Programmation : ${SCHEDULE_MAX_DAYS} jours maximum.`);
  }

  try {
    const client = getServiceClient();
    const { data, error } = await client
      .from("admin_broadcasts")
      .insert({
        ...columns(form, session.userId),
        scheduled_at: scheduledAt,
        status: scheduledAt ? "scheduled" : "sending",
        started_at: scheduledAt ? null : new Date().toISOString(),
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    const row = data as BroadcastRow;

    await logAdminAction(session.supabase, {
      actorUserId: session.userId,
      action: scheduledAt ? "BROADCAST_SCHEDULE" : "BROADCAST_SEND",
      targetType: "admin_broadcast",
      targetId: row.id,
      after: { kind: form.kind, target: form.target.type, channels: form.channels, scheduled_at: scheduledAt },
    });

    if (scheduledAt) {
      revalidatePath(PAGE_PATH);
      return { success: true, message: `Programmé pour le ${parisDateTimeLabel(scheduledAt)} (heure de Paris, ±15 min).` };
    }
    const counts = await executeBroadcast({ client }, row);
    revalidatePath(PAGE_PATH);
    return { success: true, message: `Envoyé : ${summary(counts)}.` };
  } catch (error) {
    return crashed("sendBroadcast", error);
  }
}

export async function cancelBroadcast(id: string): Promise<NotifyResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  if (!z.uuid().safeParse(id).success) return failure("Envoi inconnu.");

  // Conditionnel : un envoi déjà pris par le cron n'est plus annulable.
  const { data, error } = await getServiceClient()
    .from("admin_broadcasts")
    .update({ status: "cancelled" })
    .eq("id", id)
    .eq("status", "scheduled")
    .select("id");
  if (error) return crashed("cancelBroadcast", new Error(error.message));
  if (!data || data.length === 0) return failure("Trop tard : cet envoi n'est plus programmé.");

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "BROADCAST_CANCEL",
    targetType: "admin_broadcast",
    targetId: id,
  });
  revalidatePath(PAGE_PATH);
  return { success: true, message: "Envoi annulé." };
}

const templateSchema = broadcastContentSchema.extend({
  name: z.string().trim().min(1, "Nom du modèle manquant.").max(60, "Nom : 60 caractères maximum."),
});

/** Crée un modèle, ou remplace celui qui porte le même nom. */
export async function saveTemplate(input: z.input<typeof templateSchema>): Promise<NotifyResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Modèle invalide.");
  const { name, kind, title, body, emailBody } = parsed.data;
  const url = normalizeInternalUrl(parsed.data.url, siteUrl());
  if (!url) return failure("Lien refusé : uniquement une page de Panier Ballon (ex. /play).");

  const { error } = await getServiceClient()
    .from("admin_broadcast_templates")
    .upsert(
      { name, kind, title, body, email_body: emailBody || null, url, updated_at: new Date().toISOString() },
      { onConflict: "name" }
    );
  if (error) return crashed("saveTemplate", new Error(error.message));
  revalidatePath(PAGE_PATH);
  return { success: true, message: `Modèle « ${name} » enregistré.` };
}

export async function deleteTemplate(id: string): Promise<NotifyResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  if (!z.uuid().safeParse(id).success) return failure("Modèle inconnu.");
  const { error } = await getServiceClient().from("admin_broadcast_templates").delete().eq("id", id);
  if (error) return crashed("deleteTemplate", new Error(error.message));
  revalidatePath(PAGE_PATH);
  return { success: true, message: "Modèle supprimé." };
}
