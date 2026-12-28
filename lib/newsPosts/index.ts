// Infos publiées par l'admin sur l'Actualité : module PUR (ni base, ni
// environnement), partagé par les actions, le formulaire, les lectures, les tests.

import { z } from "zod";
import { normalizeInternalUrl } from "@/lib/admin-notify";

export const NEWS_TITLE_MAX = 80;
export const NEWS_BODY_MAX = 1000;
/** Une info non épinglée quitte l'Actualité après ce délai ; une épinglée reste. */
export const NEWS_VISIBLE_DAYS = 14;
/** Nombre d'infos non épinglées affichées au plus. */
export const NEWS_RECENT_MAX = 5;

export type NewsPost = {
  id: string;
  title: string;
  body: string;
  url: string | null;
  createdAt: string;
  pinnedAt: string | null;
};

export const newsPostFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Titre manquant.")
    .max(NEWS_TITLE_MAX, `Titre : ${NEWS_TITLE_MAX} caractères maximum.`),
  body: z
    .string()
    .trim()
    .min(1, "Texte manquant.")
    .max(NEWS_BODY_MAX, `Texte : ${NEWS_BODY_MAX} caractères maximum.`),
  /** Vide : pas de lien. */
  url: z.string().trim(),
});
export type NewsPostForm = z.infer<typeof newsPostFormSchema>;

export function parseNewsPostForm(
  input: NewsPostForm,
  siteOrigin: string
): { post: { title: string; body: string; url: string | null } } | { error: string } {
  const parsed = newsPostFormSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  const { title, body } = parsed.data;
  if (!parsed.data.url) return { post: { title, body, url: null } };
  const url = normalizeInternalUrl(parsed.data.url, siteOrigin);
  if (!url) return { error: "Lien refusé : uniquement une page de Panier Ballon (ex. /play)." };
  return { post: { title, body, url } };
}

/** Début de la période d'affichage des infos non épinglées. */
export const newsVisibleSince = (nowMs: number) => nowMs - NEWS_VISIBLE_DAYS * 24 * 60 * 60 * 1000;

/** Ce que voit le joueur : épinglées (dernière épinglée d'abord), puis récentes. */
export function splitNewsPosts(posts: NewsPost[], nowMs: number): { pinned: NewsPost[]; recent: NewsPost[] } {
  const since = newsVisibleSince(nowMs);
  return {
    pinned: posts
      .filter((post) => post.pinnedAt !== null)
      .sort((a, b) => Date.parse(b.pinnedAt!) - Date.parse(a.pinnedAt!)),
    recent: posts
      .filter((post) => post.pinnedAt === null && Date.parse(post.createdAt) >= since)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, NEWS_RECENT_MAX),
  };
}

/** Date la plus récente (pastille de l'onglet Actualité), null si aucune. */
export function latestIso(...dates: (string | null | undefined)[]): string | null {
  return dates.reduce<string | null>(
    (latest, date) => (date && (latest === null || Date.parse(date) > Date.parse(latest)) ? date : latest),
    null
  );
}
