import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { nyDateString } from "@/lib/dates/newyork";
import { probaToDifficulty } from "./difficultyTiers";
import { betIdentityKey, recalcStoredBet, STORED_BET_COLUMNS, type RecalcContext, type StoredBet } from "./recalcStoredBet";
import { resolveMatchTeamNames, resolveMatchTeams, resolveSeriesHomeCourtTeam } from "./structureAndScoreBet";

// Au coup d'envoi, la proba provisoire de chaque pari calculable est refaite avec
// les dernières stats, puis figée avec sa difficulté et ses points. Appelé quand un
// match passe EN COURS, par le cron de rattrapage, et avant toute résolution.
// Sans risque à rejouer : la fonction SQL finalize_bet_proba refuse un pari déjà
// figé, corrigé par un admin, résolu, ou modifié depuis la lecture.
// Un calcul en échec n'écrit rien : la proba de soumission reste en vigueur (R4)
// et le passage suivant réessaie tant que le pari n'est pas résolu.

type ServiceClient = ReturnType<typeof getServiceClient>;
type DueRow = StoredBet & { final_proba_at: string | null };
type MatchTiming = { id: string; series_id: string; status: string; scheduled_at: string | null };

export type FinalizeSummary = {
  due: number;
  calculations: number;
  finalized: string[];
  failed: string[];
  /** Pas traités faute de temps : repris au passage suivant. */
  postponed: string[];
};

const CONCURRENCY = 4;
/** Au-delà, un pari encore ouvert relève de la résolution manuelle. */
const MAX_AGE_MS = 48 * 3600 * 1000;

export async function finalizeDueBetProbas(
  /** budgetMs : durée totale, appels en cours compris (la fonction rend la main à l'échéance). */
  options: { budgetMs?: number; now?: Date } = {},
): Promise<FinalizeSummary> {
  const { budgetMs = 50_000, now = new Date() } = options;
  const startedAt = Date.now();
  const supabase = getServiceClient();
  const summary: FinalizeSummary = { due: 0, calculations: 0, finalized: [], failed: [], postponed: [] };

  const { data, error } = await supabase
    .from("bets")
    .select(`${STORED_BET_COLUMNS}, final_proba_at`)
    .eq("status", "VALIDATED")
    .eq("is_calculable", true)
    .eq("is_admin_corrected", false)
    .eq("difficulty_fixed_by_admin", false)
    .is("validated_by_admin_id", null);
  if (error) throw new Error(`bets : ${error.message}`);
  const bets = (data ?? []) as unknown as DueRow[];
  if (bets.length === 0) return summary;

  const tipoffs = await loadTipoffs(supabase, bets);
  const groups = new Map<string, { match: MatchTiming; bets: DueRow[] }>();
  for (const bet of bets) {
    const match = tipoffs.get(bet.id);
    if (!match?.scheduled_at || (match.status !== "IN_PROGRESS" && match.status !== "FINISHED")) continue;
    const tipoff = Date.parse(match.scheduled_at);
    if (tipoff > now.getTime() || now.getTime() - tipoff > MAX_AGE_MS) continue;
    if (bet.final_proba_at && Date.parse(bet.final_proba_at) >= tipoff) continue;
    summary.due++;
    const key = betIdentityKey(bet);
    const group = groups.get(key);
    if (group) group.bets.push(bet);
    else groups.set(key, { match, bets: [bet] });
  }

  const contexts = new Map<string, Promise<RecalcContext | null>>();
  const queue = [...groups.values()];
  const running = new Set<string[]>();
  let expired = false;
  async function worker(): Promise<void> {
    for (let group = queue.shift(); group; group = queue.shift()) {
      const ids = group.bets.map((b) => b.id);
      if (expired || Date.now() - startedAt > budgetMs) {
        summary.postponed.push(...ids);
        continue;
      }
      running.add(ids);
      try {
        const bet = group.bets[0];
        const contextKey = bet.scope === "MATCH" ? group.match.id : bet.id;
        if (!contexts.has(contextKey)) contexts.set(contextKey, loadContext(supabase, bet, group.match));
        const context = await contexts.get(contextKey)!;
        summary.calculations++;
        const outcome = context ? await recalcStoredBet(bet, context) : ({ kind: "FAILED" } as const);
        if (expired) return;
        if (outcome.kind === "FAILED") {
          summary.failed.push(...ids);
          continue;
        }
        const proba = outcome.kind === "PROBA" ? outcome.proba : null;
        for (const b of group.bets) {
          const { data: written, error: writeError } = await supabase.rpc("finalize_bet_proba", {
            p_bet_id: b.id,
            p_validated_at: b.validated_at,
            p_proba: proba,
            p_difficulty: proba === null ? null : probaToDifficulty(proba),
          });
          if (writeError) summary.failed.push(b.id);
          else if (written === "DONE") summary.finalized.push(b.id);
        }
      } catch (e) {
        console.error("recalcul coup d'envoi :", e instanceof Error ? e.message : e);
        if (!expired) summary.failed.push(...ids);
      } finally {
        running.delete(ids);
      }
    }
  }
  // Un service qui accepte sans répondre ne doit pas retenir l'appelant (limite Vercel : 60 s).
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      summary.postponed.push(...[...running, ...queue.map((g) => g.bets.map((b) => b.id))].flat().filter((id) => !summary.finalized.includes(id)));
      resolve();
    }, Math.max(0, budgetMs - (Date.now() - startedAt)));
  });
  await Promise.race([Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker)), deadline]);
  clearTimeout(timer);
  if (summary.due > 0) {
    console.log(
      `recalcul coup d'envoi : ${summary.due} pari(s), ${summary.calculations} calcul(s), ${summary.finalized.length} figé(s), ` +
        `${summary.failed.length} en échec, ${summary.postponed.length} reporté(s)`,
    );
  }
  return summary;
}

/** Le match qui ferme chaque pari : le sien, ou le premier de la série. */
async function loadTipoffs(supabase: ServiceClient, bets: DueRow[]): Promise<Map<string, MatchTiming>> {
  const columns = "id, series_id, status, scheduled_at";
  const matchIds = [...new Set(bets.filter((b) => b.scope === "MATCH" && b.match_id).map((b) => b.match_id!))];
  const seriesIds = [...new Set(bets.filter((b) => b.scope === "SERIES").map((b) => b.series_id))];
  const [byMatch, bySeries] = await Promise.all([
    matchIds.length ? supabase.from("matches").select(columns).in("id", matchIds) : { data: [], error: null },
    seriesIds.length ? supabase.from("matches").select(columns).in("series_id", seriesIds) : { data: [], error: null },
  ]);
  const error = byMatch.error ?? bySeries.error;
  if (error) throw new Error(`matches : ${error.message}`);

  const matchById = new Map(((byMatch.data ?? []) as MatchTiming[]).map((m) => [m.id, m]));
  const firstBySeries = new Map<string, MatchTiming>();
  for (const m of (bySeries.data ?? []) as MatchTiming[]) {
    if (!m.scheduled_at) continue;
    const first = firstBySeries.get(m.series_id);
    if (!first || Date.parse(m.scheduled_at) < Date.parse(first.scheduled_at!)) firstBySeries.set(m.series_id, m);
  }
  const result = new Map<string, MatchTiming>();
  for (const bet of bets) {
    const match = bet.scope === "MATCH" ? matchById.get(bet.match_id ?? "") : firstBySeries.get(bet.series_id);
    if (match) result.set(bet.id, match);
  }
  return result;
}

async function loadContext(supabase: ServiceClient, bet: StoredBet, match: MatchTiming): Promise<RecalcContext | null> {
  const teams = await resolveMatchTeams(supabase, match.id);
  if (!teams) return null;
  if (bet.scope === "MATCH") {
    return { ...teams, teamNames: await resolveMatchTeamNames(supabase, bet.series_id, match.id) };
  }
  const homeCourt = await resolveSeriesHomeCourtTeam(supabase, bet.series_id);
  return {
    ...teams,
    ...(homeCourt ?? {}),
    nbaDate: nyDateString(new Date(match.scheduled_at!)),
    teamNames: null,
    playerTeamName: await loadPlayerTeamName(supabase, bet.structured_player_id, [teams.homeTeamId, teams.awayTeamId]),
  };
}

/** Équipe du joueur d'après son dernier match, si c'est l'une des deux de la série. */
async function loadPlayerTeamName(supabase: ServiceClient, playerId: number | null, teamIds: string[]): Promise<string | null> {
  if (playerId === null) return null;
  const { data: last } = await supabase
    .from("stats_box_scores")
    .select("team_id")
    .eq("player_id", playerId)
    .order("game_date", { ascending: false })
    .limit(1)
    .maybeSingle<{ team_id: number }>();
  if (!last) return null;
  const { data: nbaTeam } = await supabase
    .from("stats_equipes")
    .select("tricode")
    .eq("team_id", last.team_id)
    .maybeSingle<{ tricode: string }>();
  const { data: teams } = await supabase.from("teams").select("name, abbreviation").in("id", teamIds);
  return (teams ?? []).find((t) => t.abbreviation === nbaTeam?.tricode)?.name ?? null;
}
