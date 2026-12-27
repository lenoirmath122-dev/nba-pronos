// Annonce libre en popup (CHANTIER_POPUP_ANNONCE_ADMIN) : module PUR (ni base,
// ni environnement), partagé par les actions, le formulaire, le watcher, les tests.

import { z } from "zod";
import { normalizeInternalUrl } from "@/lib/admin-notify";
import { parisLocalToUtcIso } from "@/lib/dates/paris";

export const ADMIN_POPUP_TITLE_MAX = 60;
export const ADMIN_POPUP_BODY_MAX = 500;
/** Coupe-circuit posé par les tests e2e (e2e/fixtures.ts). */
export const ADMIN_POPUP_DISABLED_KEY = "admin-popup:disabled";
export const adminPopupSeenKey = (id: string) => `admin-popup:seen:${id}`;

/** Ce que reçoit le joueur. */
export type MyAdminPopup = { id: string; title: string; body: string; url: string | null };

export const adminPopupFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Titre manquant.")
    .max(ADMIN_POPUP_TITLE_MAX, `Titre : ${ADMIN_POPUP_TITLE_MAX} caractères maximum.`),
  body: z
    .string()
    .trim()
    .min(1, "Texte manquant.")
    .max(ADMIN_POPUP_BODY_MAX, `Texte : ${ADMIN_POPUP_BODY_MAX} caractères maximum.`),
  /** Vide : pas de lien. */
  url: z.string().trim(),
  /** Heure de Paris « YYYY-MM-DDTHH:mm ». */
  endsLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Date de fin manquante ou invalide."),
});
export type AdminPopupForm = z.infer<typeof adminPopupFormSchema>;

export type ParsedAdminPopup = { title: string; body: string; url: string | null; endsAt: string };

export function parseAdminPopupForm(
  input: AdminPopupForm,
  siteOrigin: string,
  nowMs: number
): { popup: ParsedAdminPopup } | { error: string } {
  const parsed = adminPopupFormSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  const { title, body, endsLocal } = parsed.data;

  let url: string | null = null;
  if (parsed.data.url) {
    url = normalizeInternalUrl(parsed.data.url, siteOrigin);
    if (!url) return { error: "Lien refusé : uniquement une page de Panier Ballon (ex. /play)." };
  }

  if (Number.isNaN(Date.parse(`${endsLocal}:00.000Z`))) return { error: "Date de fin manquante ou invalide." };
  const endsAt = parisLocalToUtcIso(endsLocal);
  if (!(Date.parse(endsAt) > nowMs)) return { error: "La date de fin est passée." };

  return { popup: { title, body, url, endsAt } };
}

/** Vrai tant que la popup n'est ni retirée ni expirée. */
export function isPopupActive(row: { ends_at: string; retracted_at: string | null }, nowMs: number): boolean {
  return row.retracted_at === null && Date.parse(row.ends_at) > nowMs;
}
