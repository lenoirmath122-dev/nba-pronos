"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { getServerClient } from "@/lib/supabase/server";
import { getProfileBadges } from "@/lib/queries/badges";
import { toClientError } from "@/lib/actions/errors";
import { setThemeCookie } from "@/lib/theme/server";
import type { BackgroundTheme, ThemePreference } from "@/lib/theme/cookie";
import { ThemePreferenceSchema, BackgroundThemeSchema, optionalBoundedText } from "@/lib/actions/validation";

const MAX_BIO_LENGTH = 2000;
const BioSchema = optionalBoundedText(MAX_BIO_LENGTH);

// Server actions de l'écran Profil (SPEC_ECRAN_PROFIL_V0_1 §7). Écriture
// directe sur `users` (RLS self-update + trigger anti-escalade déjà en
// place, migration #3 — aucune migration nécessaire pour ce lot, §12).
// Formulaires natifs SANS JS (§1) : chaque action reçoit un FormData brut et
// REDIRIGE, même patron que requestPredictionCorrectionFormAction
// (lib/actions/corrections.ts) — une erreur est portée par l'URL de
// redirection, jamais par un état client (pas de useActionState ici).

type ActionResult = { success: true } | { success: false; error: string };

type ThemeRow = { theme_preference: ThemePreference; background_theme: BackgroundTheme };

/** Écrit un réglage d'apparence et rend le résultat : l'écran a déjà changé
 *  côté client (ThemeSection), qui revient en arrière si l'écriture échoue. */
async function saveAppearance(patch: Partial<ThemeRow>, action: string): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: saved, error } = await supabase
    .from("users")
    .update(patch)
    .eq("id", user!.id)
    .select("theme_preference, background_theme")
    .single<ThemeRow>();
  if (error) return { success: false, error: toClientError(action, error) };

  // Cookie lu avant le premier rendu sur toutes les pages (lib/theme/cookie.ts).
  await setThemeCookie(saved!.theme_preference, saved!.background_theme);
  revalidatePath("/", "layout"); // app/(app)/layout.tsx relit le thème (<ThemeSync>)
  return { success: true };
}

/** Thème Sombre/Clair/Photo (§4, 3e valeur PHOTO le 06/08/2026). */
export async function updateThemePreference(theme: string): Promise<ActionResult> {
  const parsed = ThemePreferenceSchema.safeParse(theme);
  if (!parsed.success) return { success: false, error: "Thème invalide." };
  return saveAppearance({ theme_preference: parsed.data }, "updateThemePreference");
}

/** Fond d'écran (§.photo-page). */
export async function updateBackgroundTheme(backgroundTheme: string): Promise<ActionResult> {
  const parsed = BackgroundThemeSchema.safeParse(backgroundTheme);
  if (!parsed.success) return { success: false, error: "Fond d'écran invalide." };
  return saveAppearance({ background_theme: parsed.data }, "updateBackgroundTheme");
}

/** Équipe favorite + bio (§3) : un seul formulaire, bouton « Enregistrer ». */
export async function updateProfile(formData: FormData): Promise<void> {
  const favoriteTeamIdRaw = String(formData.get("favoriteTeamId") ?? "");
  const favoriteTeamId = favoriteTeamIdRaw === "" ? null : favoriteTeamIdRaw;
  const bioParsed = BioSchema.safeParse(String(formData.get("bio") ?? ""));
  if (!bioParsed.success) {
    redirect(`/profile/modifier?profileError=${encodeURIComponent(`${MAX_BIO_LENGTH} caractères maximum pour la présentation.`)}`, RedirectType.replace);
  }
  const bio = bioParsed.data;

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase
    .from("users")
    .update({ favorite_team_id: favoriteTeamId, bio })
    .eq("id", user!.id);

  if (error) {
    redirect(`/profile/modifier?profileError=${encodeURIComponent(toClientError("updateProfile", error))}`, RedirectType.replace);
  }

  revalidatePath("/profile/modifier");
  revalidatePath("/profile");
  // `replace` : sinon le premier « retour » ramène sur ce même écran.
  redirect("/profile/modifier?saved=1", RedirectType.replace);
}

const MAX_PINNED_BADGES = 3;

/** Badges épinglés dans le bandeau (BACKLOG_V1.md, cadré le 27/08/2026) :
 *  choix manuel du joueur, jusqu'à 3, uniquement parmi les débloqués --
 *  bouton « Mettre en vitrine » de la fiche badge (components/badges/BadgesTab.tsx),
 *  même patron formulaire natif + redirection que le reste de ce fichier. */
/** Retour après une action de vitrine : seulement une page « Mon profil »
 *  (jamais une URL arbitraire venue du formulaire). */
function profileReturnTo(formData: FormData): string {
  const value = String(formData.get("returnTo") ?? "");
  return /^\/profile(\?[\w=&-]*)?$/.test(value) ? value : "/profile?tab=badges";
}

export async function togglePinnedBadgeFormAction(formData: FormData): Promise<void> {
  const badgeId = String(formData.get("badgeId") ?? "");
  const back = profileReturnTo(formData);
  if (!badgeId) redirect("/profile?tab=badges");

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: row } = await supabase
    .from("users")
    .select("pinned_badge_ids")
    .eq("id", user!.id)
    .single<{ pinned_badge_ids: string[] }>();
  const current = row?.pinned_badge_ids ?? [];

  let next: string[];
  if (current.includes(badgeId)) {
    next = current.filter((id) => id !== badgeId);
  } else {
    if (current.length >= MAX_PINNED_BADGES) {
      redirect(`/profile?tab=badges&profileError=${encodeURIComponent(`${MAX_PINNED_BADGES} badges épinglés maximum.`)}`);
    }
    // Défense en profondeur -- la fiche badge ne propose déjà le bouton
    // que sur un badge débloqué, cf. commentaire ci-dessus.
    const badges = await getProfileBadges();
    const target = badges.categories.flatMap((c) => c.badges).find((b) => b.id === badgeId);
    const unlocked = target ? (target.kind === "tiered" ? target.tier !== null : target.unlocked) : false;
    if (!unlocked) {
      redirect(`/profile?tab=badges&profileError=${encodeURIComponent("Ce badge n'est pas encore débloqué.")}`);
    }
    next = [...current, badgeId];
  }

  const { error } = await supabase.from("users").update({ pinned_badge_ids: next }).eq("id", user!.id);
  if (error) {
    redirect(`/profile?tab=badges&profileError=${encodeURIComponent(toClientError("togglePinnedBadgeFormAction", error))}`);
  }

  revalidatePath("/profile");
  redirect(back);
}

/** Met un badge débloqué dans un emplacement précis de la vitrine (0 à 2),
 *  depuis la fenêtre de choix de l'en-tête du profil : remplace l'occupant de
 *  l'emplacement, ou s'ajoute en fin de liste si l'emplacement est libre. Un
 *  badge déjà en vitrine change simplement de place. Sans redirection : la
 *  fenêtre se ferme ou affiche l'erreur elle-même. */
export async function setShowcaseBadgeAction(badgeId: string, slot: number): Promise<ActionResult> {
  if (!badgeId || !Number.isInteger(slot) || slot < 0 || slot >= MAX_PINNED_BADGES) {
    return { success: false, error: "Choix invalide." };
  }

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const badges = await getProfileBadges();
  const target = badges.categories.flatMap((c) => c.badges).find((b) => b.id === badgeId);
  const unlocked = target ? (target.kind === "tiered" ? target.tier !== null : target.unlocked) : false;
  if (!unlocked) return { success: false, error: "Ce badge n'est pas encore débloqué." };

  const { data: row, error: readError } = await supabase
    .from("users")
    .select("pinned_badge_ids")
    .eq("id", user!.id)
    .single<{ pinned_badge_ids: string[] }>();
  // Lecture ratée : ne surtout pas réécrire la vitrine à partir d'une liste vide.
  if (readError) return { success: false, error: toClientError("setShowcaseBadgeAction", readError) };
  const current = row?.pinned_badge_ids ?? [];
  const without = current.filter((id) => id !== badgeId);
  const next = [...without];
  next.splice(Math.min(slot, without.length), current[slot] && current[slot] !== badgeId ? 1 : 0, badgeId);

  const { error } = await supabase.from("users").update({ pinned_badge_ids: next.slice(0, MAX_PINNED_BADGES) }).eq("id", user!.id);
  if (error) return { success: false, error: toClientError("setShowcaseBadgeAction", error) };

  revalidatePath("/profile");
  return { success: true };
}

/** Retire un badge de la vitrine, depuis la même fenêtre. */
export async function removeShowcaseBadgeAction(badgeId: string): Promise<ActionResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: row, error: readError } = await supabase
    .from("users")
    .select("pinned_badge_ids")
    .eq("id", user!.id)
    .single<{ pinned_badge_ids: string[] }>();
  // Lecture ratée : ne surtout pas réécrire la vitrine à partir d'une liste vide.
  if (readError) return { success: false, error: toClientError("removeShowcaseBadgeAction", readError) };
  const next = (row?.pinned_badge_ids ?? []).filter((id) => id !== badgeId);

  const { error } = await supabase.from("users").update({ pinned_badge_ids: next }).eq("id", user!.id);
  if (error) return { success: false, error: toClientError("removeShowcaseBadgeAction", error) };

  revalidatePath("/profile");
  return { success: true };
}
