import { cache } from "react";
import { getServerClient } from "@/lib/supabase/server";
import {
  resolveTier,
  nextThreshold,
  TIERED_BADGE_THRESHOLDS,
  veteranThresholds,
  LADDER_BADGE_THRESHOLD,
  type BadgeId,
  type BadgeTier,
  type TieredBadgeId,
  type LadderBadgeId,
} from "@/lib/badges/thresholds";
import { BADGE_CATEGORIES, BADGE_LABELS, BADGE_DESCRIPTIONS, type BadgeCategoryId } from "@/lib/badges/labels";
import type { BetCategory } from "@/lib/labels/bets";
import { resolveShowcase } from "@/lib/badges/showcase";

// Onglet Stats > Badges (SPEC_BADGES_PERMANENTS_V0_1.md, phases 1+2+3 —
// catalogue de base complet, Métronome/Fidèle inclus ; seul Grimpeur reste
// hors périmètre). Contrairement à getProfileStats (lib/queries/stats.ts),
// lecture À VIE (toutes compétitions confondues, pas seulement la
// compétition ACTIVE) et SANS paramètre de scope ligue — aucune comparaison
// entre joueurs sur un accomplissement personnel (spec §1).
//
// Pilier RETIRÉ le 10/08/2026 (migration #28, fusionné dans Fidèle — sa
// description révisée était identique à la définition déjà codée de
// Fidèle, cf. lib/badges/thresholds.ts).

export type BadgeDisplay =
  | { kind: "tiered"; id: TieredBadgeId; label: string; description: string; value: number; tier: BadgeTier | null; nextThreshold: number | null; thresholds?: readonly number[]; pinned: boolean }
  | { kind: "binary"; id: "COMPLETISTE" | "SOCIABLE"; label: string; description: string; unlocked: boolean; pinned: boolean }
  | { kind: "ladderStep"; id: LadderBadgeId; label: string; description: string; level: 1 | 2 | 3 | 4 | 5; value: number; unlocked: boolean; threshold: number; pinned: boolean };

export type ProfileBadgesData = {
  categories: { id: BadgeCategoryId; title: string; badges: BadgeDisplay[] }[];
  // Badges épinglés par le joueur (max 3, users.pinned_badge_ids, migration
  // 20260827090000) -- déjà résolus et dans l'ordre choisi, pour l'affichage
  // dans le bandeau du profil sans dupliquer la logique de recherche côté
  // page.tsx.
  pinnedBadges: BadgeDisplay[];
};

type UserBadgesLifetimeRow = {
  user_id: string;
  competitions_played: number;
  match_correct_winners: number;
  match_exact_margins: number;
  match_close_margins: number;
  match_predictions_committed: number;
  bracket_correct_winners: number;
  bracket_exact_scores: number;
  bracket_correct_matchups: number;
  bracket_perfect_rounds: number;
  has_validated_bracket: boolean;
  bets_won_by_category: Partial<Record<BetCategory, number>>;
  bets_attempted_by_difficulty: Partial<Record<"1" | "2" | "3" | "4" | "5", number>>;
  bets_posted_total: number;
  bets_posted_fun_off_court: number;
  matches_points_lifetime: number;
  bracket_points_lifetime: number;
  bets_points_lifetime: number;
  total_points_lifetime: number;
  podium_days: number;
  has_league_membership: boolean;
};

// Une ligne par (compétition, joueur) — le RECORD à vie affiché par le
// badge (Métronome/Fidèle) est le max de ces lignes, réduit ici plutôt
// qu'en SQL (spec §2, choisi pour rester simple sur ce 1er usage de
// gaps-and-islands dans ce dépôt).
type UserCompetitionStreakRow = {
  user_id: string;
  competition_id: string;
  metronome_streak: number;
  fidele_streak: number;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** targetUserId optionnel (27/08/2026, réutilisé par la page publique
 *  `/players/[userId]` pour ses badges épinglés) -- par défaut le joueur de
 *  la session courante. `user_badges_lifetime`/`user_competition_streaks`
 *  sont des vues `security_invoker = false` (migrations #25/#26, safe car
 *  agrégats seuls) et `users` a `users_select using (true)` -- déjà lisibles
 *  pour n'importe quel user_id, même contrainte que `getPlayerProfile()`
 *  (lib/queries/player-profile.ts). */
export function getProfileBadges(targetUserId?: string): Promise<ProfileBadgesData> {
  return readProfileBadges(targetUserId);
}

// Lu une seule fois par requête, donc par joueur : l'en-tête et l'onglet du
// profil demandent la même chose (jamais partagé entre deux joueurs).
const readProfileBadges = cache(async (targetUserId: string | undefined): Promise<ProfileBadgesData> => {
  const supabase = await getServerClient();

  let userId = targetUserId;
  if (!userId) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { categories: [], pinnedBadges: [] };
    userId = user.id;
  }

  const [{ data: badgeRow }, { data: profileRow }, { data: streakRows }] = await Promise.all([
    supabase.from("user_badges_lifetime").select("*").eq("user_id", userId).maybeSingle<UserBadgesLifetimeRow>(),
    supabase.from("users").select("created_at, pinned_badge_ids").eq("id", userId).single<NonNullable<ProfileRow>>(),
    supabase
      .from("user_competition_streaks")
      .select("user_id, competition_id, metronome_streak, fidele_streak")
      .eq("user_id", userId)
      .returns<UserCompetitionStreakRow[]>(),
  ]);

  return buildProfileBadges(userId, badgeRow, profileRow, streakRows ?? []);
});

type ProfileRow = { created_at: string; pinned_badge_ids: string[] } | null;

// Calcul des paliers partagé par la page Badges (un joueur) et la vitrine du
// classement (getShowcaseBadges, plusieurs joueurs) : une seule définition.
function buildProfileBadges(
  userId: string,
  badgeRow: UserBadgesLifetimeRow | null,
  profileRow: ProfileRow,
  streakRows: UserCompetitionStreakRow[]
): ProfileBadgesData {
  // Aucune ligne dans la vue = joueur sans aucune activité à vie (jamais
  // pronostiqué/parié/rempli de bracket) — tous les compteurs à 0, pas une
  // erreur (même repli que les vues user_scores/user_recent_form ailleurs).
  const row: UserBadgesLifetimeRow =
    badgeRow ?? {
      user_id: userId,
      competitions_played: 0,
      match_correct_winners: 0,
      match_exact_margins: 0,
      match_close_margins: 0,
      match_predictions_committed: 0,
      bracket_correct_winners: 0,
      bracket_exact_scores: 0,
      bracket_correct_matchups: 0,
      bracket_perfect_rounds: 0,
      has_validated_bracket: false,
      bets_won_by_category: {},
      bets_attempted_by_difficulty: {},
      bets_posted_total: 0,
      bets_posted_fun_off_court: 0,
      matches_points_lifetime: 0,
      bracket_points_lifetime: 0,
      bets_points_lifetime: 0,
      total_points_lifetime: 0,
      podium_days: 0,
      has_league_membership: false,
    };

  const accountAgeDays = profileRow?.created_at
    ? Math.floor((Date.now() - new Date(profileRow.created_at).getTime()) / MS_PER_DAY)
    : 0;

  const metronomeRecord = streakRows.reduce((max, r) => Math.max(max, r.metronome_streak), 0);
  const fideleRecord = streakRows.reduce((max, r) => Math.max(max, r.fidele_streak), 0);

  const pinnedIds = profileRow?.pinned_badge_ids ?? [];
  const isPinned = (id: BadgeId) => pinnedIds.includes(id);

  const tieredValues: Record<TieredBadgeId, number> = {
    CHIRURGIEN: row.match_correct_winners,
    HORLOGER: row.match_exact_margins,
    OEIL_DE_LYNX: row.match_close_margins,
    METRONOME: metronomeRecord,
    MACHINE_A_PRONOS: row.match_predictions_committed,

    CHIRURGIEN_SERIE: row.bracket_correct_winners,
    SCOREUR_SERIE: row.bracket_exact_scores,
    VISIONNAIRE: row.bracket_correct_matchups,
    SANS_FAUTE: row.bracket_perfect_rounds,

    SCOUT: row.bets_won_by_category.PLAYER_PROP ?? 0,
    COMPTABLE: row.bets_won_by_category.SCORE_TOTAL ?? 0,
    TACTICIEN: row.bets_won_by_category.TEAM_PROP ?? 0,
    MINUTEUR: row.bets_won_by_category.PERIOD ?? 0,
    DUELLISTE: row.bets_won_by_category.HEAD_TO_HEAD ?? 0,
    CHRONOMETRE: row.bets_won_by_category.PLAYING_TIME ?? 0,
    ASSEMBLEUR: row.bets_won_by_category.MULTI_PLAYER_COMBO ?? 0,
    LIMIER: row.bets_won_by_category.GAME_EVENT ?? 0,
    FANTAISISTE: row.bets_won_by_category.FUN_OFF_COURT ?? 0,
    ACCRO_DU_PARI: row.bets_posted_total,
    MAINO: row.bets_posted_fun_off_court,

    COLLECTIONNEUR: row.total_points_lifetime,
    PRONOS_MASTER: row.matches_points_lifetime,
    BRACKET_MASTER: row.bracket_points_lifetime,
    PARIS_PERSOS_MASTER: row.bets_points_lifetime,
    PODIUMISTA: row.podium_days,

    FIDELE: fideleRecord,
    VETERAN: row.competitions_played,
    DOYEN: accountAgeDays,
  };

  const badgeById = new Map<BadgeId, BadgeDisplay>();

  for (const id of Object.keys(tieredValues) as TieredBadgeId[]) {
    const value = tieredValues[id];
    const thresholds = id === "VETERAN" ? veteranThresholds(profileRow?.created_at) : TIERED_BADGE_THRESHOLDS[id];
    badgeById.set(id, {
      kind: "tiered",
      id,
      label: BADGE_LABELS[id],
      description: BADGE_DESCRIPTIONS[id],
      value,
      tier: resolveTier(value, thresholds),
      nextThreshold: nextThreshold(value, thresholds),
      thresholds,
      pinned: isPinned(id),
    });
  }

  badgeById.set("COMPLETISTE", {
    kind: "binary",
    id: "COMPLETISTE",
    label: BADGE_LABELS.COMPLETISTE,
    description: BADGE_DESCRIPTIONS.COMPLETISTE,
    unlocked: row.has_validated_bracket,
    pinned: isPinned("COMPLETISTE"),
  });
  badgeById.set("SOCIABLE", {
    kind: "binary",
    id: "SOCIABLE",
    label: BADGE_LABELS.SOCIABLE,
    description: BADGE_DESCRIPTIONS.SOCIABLE,
    unlocked: row.has_league_membership,
    pinned: isPinned("SOCIABLE"),
  });

  for (const id of Object.keys(LADDER_BADGE_THRESHOLD) as LadderBadgeId[]) {
    const { difficulty, threshold } = LADDER_BADGE_THRESHOLD[id];
    const value = row.bets_attempted_by_difficulty[String(difficulty) as "1" | "2" | "3" | "4" | "5"] ?? 0;
    badgeById.set(id, {
      kind: "ladderStep",
      id,
      label: BADGE_LABELS[id],
      description: BADGE_DESCRIPTIONS[id],
      level: difficulty,
      value,
      unlocked: value >= threshold,
      threshold,
      pinned: isPinned(id),
    });
  }

  return {
    categories: BADGE_CATEGORIES.map((category) => ({
      id: category.id,
      title: category.title,
      badges: category.badges.map((id) => badgeById.get(id) as BadgeDisplay),
    })),
    // Filtre défensif (id stocké devenu inconnu) plutôt qu'un cast -- ne
    // devrait jamais arriver, les tiers ne régressent jamais.
    pinnedBadges: pinnedIds.map((id) => badgeById.get(id as BadgeId)).filter((b): b is BadgeDisplay => b !== undefined),
  };
}

/** Badges de plusieurs joueurs d'un coup (vitrine du classement) : une requête
 *  par source, filtrée par `in(user_id, ...)`, au lieu d'une lecture par joueur.
 *  Les mêmes vues `security_invoker = false` que getProfileBadges (agrégats
 *  seuls). Renvoie, pour chaque id demandé, tous ses badges à plat dans l'ordre
 *  du catalogue, prêts pour `resolveShowcase` ; l'ordre d'épinglage est dans
 *  `pinnedIds`. */
export async function getShowcaseBadges(
  userIds: string[]
): Promise<Map<string, { badges: BadgeDisplay[]; pinnedIds: string[] }>> {
  const result = new Map<string, { badges: BadgeDisplay[]; pinnedIds: string[] }>();
  if (userIds.length === 0) return result;
  const supabase = await getServerClient();

  const [{ data: badgeRows }, { data: profileRows }, { data: streakRows }] = await Promise.all([
    supabase.from("user_badges_lifetime").select("*").in("user_id", userIds).returns<UserBadgesLifetimeRow[]>(),
    supabase
      .from("users")
      .select("id, created_at, pinned_badge_ids")
      .in("id", userIds)
      .returns<(NonNullable<ProfileRow> & { id: string })[]>(),
    supabase
      .from("user_competition_streaks")
      .select("user_id, competition_id, metronome_streak, fidele_streak")
      .in("user_id", userIds)
      .returns<UserCompetitionStreakRow[]>(),
  ]);

  const badgeByUser = new Map((badgeRows ?? []).map((row) => [row.user_id, row]));
  const profileByUser = new Map((profileRows ?? []).map((row) => [row.id, row]));
  const streaksByUser = new Map<string, UserCompetitionStreakRow[]>();
  for (const row of streakRows ?? []) {
    const list = streaksByUser.get(row.user_id) ?? [];
    list.push(row);
    streaksByUser.set(row.user_id, list);
  }

  for (const userId of userIds) {
    const profile = profileByUser.get(userId) ?? null;
    const { categories } = buildProfileBadges(
      userId,
      badgeByUser.get(userId) ?? null,
      profile,
      streaksByUser.get(userId) ?? []
    );
    result.set(userId, {
      badges: categories.flatMap((category) => category.badges),
      pinnedIds: profile?.pinned_badge_ids ?? [],
    });
  }
  return result;
}

/** Vitrine résolue (resolveShowcase) de chaque joueur d'une liste : une seule
 *  salve de requêtes pour tout le classement, pas une par ligne. `max` = nombre
 *  d'écussons à garder (3 : la CSS en masque 2 en portrait mobile, D2). */
export async function getRowShowcases(userIds: string[], max: number): Promise<Map<string, BadgeDisplay[]>> {
  const raw = await getShowcaseBadges(userIds);
  const result = new Map<string, BadgeDisplay[]>();
  for (const [userId, { badges, pinnedIds }] of raw) {
    result.set(userId, resolveShowcase(badges, pinnedIds, max));
  }
  return result;
}
