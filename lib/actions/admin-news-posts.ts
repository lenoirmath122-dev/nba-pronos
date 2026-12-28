"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logAdminAction } from "@/lib/actions/audit";
import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import { siteUrl } from "@/lib/email/send";
import { parseNewsPostForm, type NewsPostForm } from "@/lib/newsPosts";
import { getServiceClient } from "@/lib/supabase/service";

// Infos de l'Actualité : session admin, écriture en service_role (aucune policy
// sur news_posts), journal sans le texte.

export type NewsPostResult = { success: true; message: string } | { success: false; error: string };

const failure = (error: string) => ({ success: false as const, error });

function crashed(what: string, message: string) {
  console.error(`${what} :`, message);
  return failure("Une erreur est survenue (migration 20261228160555 poussée ?).");
}

function refresh() {
  revalidatePath("/admin/actualites");
  revalidatePath("/home");
}

export async function publishNewsPost(input: NewsPostForm, pinned: boolean): Promise<NewsPostResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  const parsed = parseNewsPostForm(input, siteUrl());
  if ("error" in parsed) return failure(parsed.error);
  const pin = pinned === true;

  const { data, error } = await getServiceClient()
    .from("news_posts")
    .insert({ ...parsed.post, created_by: session.userId, pinned_at: pin ? new Date().toISOString() : null })
    .select("id")
    .single();
  if (error) return crashed("publishNewsPost", error.message);

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "NEWS_POST_PUBLISH",
    targetType: "news_post",
    targetId: data.id as string,
    after: { pinned: pin, has_url: parsed.post.url !== null },
  });
  refresh();
  return { success: true, message: pin ? "Info publiée et épinglée." : "Info publiée." };
}

/** Modifie une info encore en ligne (échec si elle a été retirée). */
async function change(
  id: string,
  what: string,
  action: string,
  message: string,
  patch: Record<string, string | null>
): Promise<NewsPostResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return failure(session.error);
  if (!z.uuid().safeParse(id).success) return failure("Info inconnue.");

  const { data, error } = await getServiceClient()
    .from("news_posts")
    .update(patch)
    .eq("id", id)
    .is("removed_at", null)
    .select("id");
  if (error) return crashed(what, error.message);
  if (!data || data.length === 0) return failure("Cette info n'est plus en ligne.");

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action,
    targetType: "news_post",
    targetId: id,
  });
  refresh();
  return { success: true, message };
}

export async function updateNewsPost(id: string, input: NewsPostForm): Promise<NewsPostResult> {
  const parsed = parseNewsPostForm(input, siteUrl());
  if ("error" in parsed) return failure(parsed.error);
  return change(id, "updateNewsPost", "NEWS_POST_EDIT", "Info modifiée.", {
    ...parsed.post,
    updated_at: new Date().toISOString(),
  });
}

export async function setNewsPostPinned(id: string, pinned: boolean): Promise<NewsPostResult> {
  return pinned === true
    ? change(id, "setNewsPostPinned", "NEWS_POST_PIN", "Info épinglée.", { pinned_at: new Date().toISOString() })
    : change(id, "setNewsPostPinned", "NEWS_POST_UNPIN", "Info désépinglée.", { pinned_at: null });
}

export async function removeNewsPost(id: string): Promise<NewsPostResult> {
  return change(id, "removeNewsPost", "NEWS_POST_REMOVE", "Info retirée.", { removed_at: new Date().toISOString() });
}
