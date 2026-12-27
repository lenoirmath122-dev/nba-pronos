"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logAdminAction } from "@/lib/actions/audit";
import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import { parseAdminPopupForm, type AdminPopupForm } from "@/lib/adminPopup";
import { siteUrl } from "@/lib/email/send";
import { getServiceClient } from "@/lib/supabase/service";

// Annonce libre en popup. Comme les notifications admin : session admin,
// écriture en service_role (aucune policy sur admin_popups), journal sans texte.

export type AdminPopupResult = { success: true; message: string } | { success: false; error: string };

const PAGE_PATH = "/admin/notifications";
const failure = (error: string) => ({ success: false as const, error });

function crashed(what: string, message: string) {
  console.error(`${what} :`, message);
  return failure("Une erreur est survenue (migration 20261224090000 poussée ?).");
}

/** Publie une nouvelle popup, qui remplace la précédente. */
export async function publishAdminPopup(input: AdminPopupForm): Promise<AdminPopupResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  const parsed = parseAdminPopupForm(input, siteUrl(), Date.now());
  if ("error" in parsed) return failure(parsed.error);
  const { title, body, url, endsAt } = parsed.popup;

  const { data, error } = await getServiceClient()
    .from("admin_popups")
    .insert({ created_by: session.userId, title, body, url, ends_at: endsAt })
    .select("id")
    .single();
  if (error) return crashed("publishAdminPopup", error.message);

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "ADMIN_POPUP_PUBLISH",
    targetType: "admin_popup",
    targetId: data.id as string,
    after: { ends_at: endsAt, has_url: url !== null },
  });
  revalidatePath(PAGE_PATH);
  return { success: true, message: "Popup publiée." };
}

export async function retractAdminPopup(id: string): Promise<AdminPopupResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  if (!z.uuid().safeParse(id).success) return failure("Popup inconnue.");

  const { data, error } = await getServiceClient()
    .from("admin_popups")
    .update({ retracted_at: new Date().toISOString() })
    .eq("id", id)
    .is("retracted_at", null)
    .select("id");
  if (error) return crashed("retractAdminPopup", error.message);
  if (!data || data.length === 0) return failure("Cette popup est déjà retirée.");

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "ADMIN_POPUP_RETRACT",
    targetType: "admin_popup",
    targetId: id,
  });
  revalidatePath(PAGE_PATH);
  return { success: true, message: "Popup retirée." };
}
