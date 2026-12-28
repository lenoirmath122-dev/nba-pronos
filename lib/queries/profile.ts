import { cache } from "react";
import { getServerClient } from "@/lib/supabase/server";
import { getAllTeams } from "@/lib/queries/teams";
import type { TeamRef } from "@/lib/queries/matches";

// Lecture de l'écran Profil (SPEC_ECRAN_PROFIL_V0_1 §9). Composants serveur
// uniquement, RLS seule autorité (users_select : `using (true)`, aucune
// colonne secrète depuis le retrait de l'email, D5).

export type ProfileData = {
  userId: string;
  pseudo: string;
  avatarUrl: string | null;
  isAdmin: boolean;
  favoriteTeamId: string | null;
  /** Résolu en plus de favoriteTeamId (même patron que
   *  lib/queries/player-profile.ts::fetchTeam) — sert à la personnalisation
   *  du bandeau par équipe favorite (04/08/2026, cf. lib/labels/teamColors.ts). */
  favoriteTeam: TeamRef | null;
  bio: string;
  /** 3e valeur PHOTO ajoutée le 06/08/2026 (migrations 20260806100000/
   *  20260806110000) : Sombre/Clair/Photo sont désormais 3 choix
   *  mutuellement exclusifs, `backgroundTheme` ci-dessous n'a plus d'effet
   *  visuel que si `theme === "PHOTO"` (app/globals.css). */
  theme: "LIGHT" | "DARK" | "PHOTO";
  /** Fond d'écran plein page (§.photo-page, app/globals.css) — même patron
   *  que `theme`, lu ici pour l'écran Profil ; app/layout.tsx fait sa PROPRE
   *  lecture pour poser l'attribut data-bg sur <html> (même redondance
   *  assumée que theme_preference, cf. commentaire de getTheme()). */
  backgroundTheme: "MURAL" | "HOOP" | "HK";
  notificationPreference: "NONE" | "PUSH" | "EMAIL";
  /** Récaps du matin (p3-10), activés par défaut. */
  recapEnabled: boolean;
  /** « Ne pas me citer » dans la popup hebdo (lot 5). */
  popupMentionsOptOut: boolean;
  /** E-mails : résultats du matin, rappels, récap du chat, nouvelles compétitions (opt-in). */
  emailResultsEnabled: boolean;
  emailRemindersEnabled: boolean;
  emailChatEnabled: boolean;
  emailNewsEnabled: boolean;
  /** Push actif (préférence PUSH + au moins un abonnement) : il remplace les e-mails de jeu. */
  pushActive: boolean;
};

export type TeamOption = {
  teamId: string;
  abbreviation: string;
  name: string;
};

export function getProfileData(): Promise<ProfileData | null> {
  return readProfileData();
}

// Lu une seule fois par requête, donc par joueur : l'en-tête et l'onglet du
// profil demandent la même chose (jamais partagé entre deux joueurs).
const readProfileData = cache(async (): Promise<ProfileData | null> => {
  const supabase = await getServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null; // ne devrait pas se produire : le layout (app) garde déjà la session.

  const { data, error } = await supabase
    .from("users")
    .select(
      "pseudo, avatar_url, role, favorite_team_id, bio, theme_preference, background_theme, notification_preference, recap_enabled, popup_mentions_opt_out, email_results_enabled, email_reminders_enabled, email_chat_enabled, email_news_enabled"
    )
    .eq("id", user.id)
    .single<{
      pseudo: string;
      avatar_url: string | null;
      role: "PLAYER" | "ADMIN";
      favorite_team_id: string | null;
      bio: string | null;
      theme_preference: "LIGHT" | "DARK" | "PHOTO";
      background_theme: "MURAL" | "HOOP" | "HK";
      notification_preference: "NONE" | "PUSH" | "EMAIL";
      recap_enabled: boolean;
      popup_mentions_opt_out: boolean;
      email_results_enabled: boolean;
      email_reminders_enabled: boolean;
      email_chat_enabled: boolean;
      email_news_enabled: boolean;
    }>();

  if (error || !data) return null;

  const favoriteTeam = data.favorite_team_id ? await fetchTeam(data.favorite_team_id) : null;
  const { count: subscriptionCount } = await supabase
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  return {
    userId: user.id,
    pseudo: data.pseudo,
    avatarUrl: data.avatar_url,
    isAdmin: data.role === "ADMIN",
    favoriteTeamId: data.favorite_team_id,
    favoriteTeam,
    bio: data.bio ?? "",
    theme: data.theme_preference,
    backgroundTheme: data.background_theme,
    notificationPreference: data.notification_preference,
    recapEnabled: data.recap_enabled,
    popupMentionsOptOut: data.popup_mentions_opt_out,
    emailResultsEnabled: data.email_results_enabled,
    emailRemindersEnabled: data.email_reminders_enabled,
    emailChatEnabled: data.email_chat_enabled,
    emailNewsEnabled: data.email_news_enabled,
    pushActive: data.notification_preference === "PUSH" && (subscriptionCount ?? 0) > 0,
  };
});

async function fetchTeam(teamId: string): Promise<TeamRef | null> {
  const teams = await getAllTeams();
  const team = teams.find((t) => t.id === teamId);
  return team ? { id: team.id, abbreviation: team.abbreviation, name: team.name } : null;
}

// Référentiel global des 30 équipes (D6, jamais scopé par compétition) — pour
// le sélecteur d'équipe favorite (§3).
export async function getTeamOptions(): Promise<TeamOption[]> {
  const teams = await getAllTeams();

  return [...teams]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((t) => ({ teamId: t.id, abbreviation: t.abbreviation, name: t.name }));
}
