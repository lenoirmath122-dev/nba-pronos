import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { personalRecap, type NightMatch, type PersonalRecap, type RecapBet, type RecapPlayer } from "./build";
import { loadCompetitionRecap } from "./load";
import { dailyPeriod, pastDailyPeriod, visibleWeeklyPeriod, type RecapKind, type RecapPeriod } from "./period";
import { TRASHTALK_HOME_URL } from "./trashtalk";
import { getTrashTalkArticles } from "./trashtalkFeed";
import { comboForRecap, getMyXmasCombo, type XmasComboView } from "@/lib/queries/competitionBonus";

// Récap affiché en tête de « Ça vient de tomber » (p3-10, fusion choisie par
// l'utilisateur le 05/10/2026 plutôt qu'un écran dédié). « Ta nuit » tous les
// jours ; « Ta semaine » en plus, du lundi 10h au mardi 10h.

export type RecapView = {
  kind: RecapKind;
  /** Jour du récap ("YYYY-MM-DD", Paris) : clé des réactions et des nuits du fil. */
  recapDate: string;
  /** Début et fin de la fenêtre : la liste « Mes paris » de la nuit lit la même. */
  startIso: string;
  endIso: string;
  /** Avant 10h : la nuit n'est pas finie, le récap se remplit encore. */
  inProgress: boolean;
  me: PersonalRecap | null;
  topScorers: RecapPlayer[];
  bestBet: RecapBet | null;
  craziestLostBet: RecapBet | null;
  weeklyTop: (RecapPlayer & { rank: number; isMe: boolean })[];
  biggestClimb: RecapPlayer[];
  sniper: RecapPlayer[];
  nightMatches: NightMatch[];
  debriefUrl: string;
  /** Combo de Noël calculé pendant cette fenêtre (récap du 26/12), sinon null. */
  xmasCombo: XmasComboView | null;
};

export type HomeRecap = { weekly: RecapView | null; daily: RecapView | null };

async function viewFor(
  supabase: SupabaseClient,
  competitionId: string,
  userId: string,
  period: RecapPeriod,
  options: { endSnapshotDate?: string } = {}
): Promise<RecapView | null> {
  const [recap, myCombo] = await Promise.all([
    loadCompetitionRecap(supabase, competitionId, period, getTrashTalkArticles, options),
    period.kind === "DAILY" ? getMyXmasCombo(supabase, competitionId, userId) : Promise.resolve(null),
  ]);
  if (!recap.hasActivity) return null;
  return {
    kind: period.kind,
    recapDate: period.recapDate,
    startIso: period.startIso,
    endIso: period.endIso,
    inProgress: period.inProgress,
    me: personalRecap(recap, userId),
    topScorers: recap.topScorers,
    bestBet: recap.bestBet,
    craziestLostBet: recap.craziestLostBet,
    weeklyTop: recap.weeklyTop.map((entry) => ({
      ...entry,
      rank: recap.periodRanks.get(entry.userId) ?? 0,
      isMe: entry.userId === userId,
    })),
    biggestClimb: recap.biggestClimb,
    sniper: recap.sniper,
    // Les scores et le débrief ne concernent que la nuit, pas toute la semaine.
    nightMatches: period.kind === "DAILY" ? recap.nightMatches : [],
    debriefUrl: TRASHTALK_HOME_URL,
    xmasCombo: comboForRecap(myCombo, period.recapDate),
  };
}

export async function getHomeRecap(
  supabase: SupabaseClient,
  competitionId: string,
  userId: string,
  nowMs: number = Date.now(),
  // Classement hebdo actif : le hebdo n'est plus poussé automatiquement et le
  // champion figé vit sur le Classement. La carte « Ta semaine » (calcul en
  // direct lundi → lundi) pourrait le contredire : on la masque.
  options: { weeklyRanking?: boolean } = {}
): Promise<HomeRecap> {
  const weeklyPeriod = options.weeklyRanking ? null : visibleWeeklyPeriod(nowMs);
  const [weekly, daily] = await Promise.all([
    weeklyPeriod ? viewFor(supabase, competitionId, userId, weeklyPeriod) : Promise.resolve(null),
    viewFor(supabase, competitionId, userId, dailyPeriod(nowMs)),
  ]);
  return { weekly, daily };
}

/** Nuit passée du fil Actualité (13/11/2026) : totaux et rangs de fin de nuit
 *  lus dans le snapshot du jour. Classement hebdo actif : le rang du snapshot
 *  est celui du général, on le retire plutôt que de mélanger les deux (même
 *  règle que withWeeklyRank pour la nuit en cours). */
export async function getPastNightView(
  supabase: SupabaseClient,
  competitionId: string,
  userId: string,
  recapDate: string,
  options: { weeklyRanking?: boolean } = {}
): Promise<RecapView | null> {
  const view = await viewFor(supabase, competitionId, userId, pastDailyPeriod(recapDate), { endSnapshotDate: recapDate });
  if (!view || !options.weeklyRanking || !view.me) return view;
  return { ...view, me: { ...view.me, rank: null, rankDelta: null, passed: [] } };
}
