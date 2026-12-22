import "server-only";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { probaToDifficulty } from "@/lib/ai/difficultyTiers";
import { buildCalculabilityDiagnosis } from "@/lib/ai/notCalculableReason";
import type { StructureAndScoreOutcome } from "@/lib/ai/structureAndScoreBet";
import { evaluateBet, type SimPlayer, type SimResult } from "./simulateBetRules";

/** Délai proche de celui de l'IA réelle : l'écran d'attente reste observable. */
const THINKING_MS = 2500;

type SeasonRow = {
  player_id: number;
  first_name: string;
  family_name: string;
  current_team_id: number;
  pts_avg: number | null;
  reb_avg: number | null;
  ast_avg: number | null;
  stl_avg: number | null;
  blk_avg: number | null;
  fg3m_avg: number | null;
};

async function loadPlayers(): Promise<SimPlayer[]> {
  const service = getServiceClient();
  const [{ data: rows }, { data: teams }] = await Promise.all([
    service
      .from("stats_player_season")
      .select("player_id, first_name, family_name, current_team_id, pts_avg, reb_avg, ast_avg, stl_avg, blk_avg, fg3m_avg"),
    service.from("stats_equipes").select("team_id, tricode"),
  ]);
  const tricodes = new Map((teams ?? []).map((t) => [t.team_id as number, t.tricode as string]));
  return ((rows ?? []) as SeasonRow[]).map((r) => ({
    id: r.player_id,
    firstName: r.first_name,
    familyName: r.family_name,
    tricode: tricodes.get(r.current_team_id) ?? "",
    avg: {
      pts: Number(r.pts_avg ?? 0),
      reb: Number(r.reb_avg ?? 0),
      ast: Number(r.ast_avg ?? 0),
      stl: Number(r.stl_avg ?? 0),
      blk: Number(r.blk_avg ?? 0),
      fg3m: Number(r.fg3m_avg ?? 0),
    },
  }));
}

export async function simulateBetEvaluation(input: {
  betId: string;
  description: string;
  seriesId: string;
  scope: "MATCH" | "SERIES";
  matchId: string | null;
  options: { confirmPlayerNotInMatch?: boolean; confirmVagueBet?: boolean };
}): Promise<StructureAndScoreOutcome> {
  const { betId, description, scope, options } = input;
  const supabase = await getServerClient();
  const nothing: StructureAndScoreOutcome = { playerNotInMatch: null };

  const [{ data: series }, players] = await Promise.all([
    supabase.from("series").select("team1_id, team2_id").eq("id", input.seriesId).maybeSingle(),
    loadPlayers(),
    new Promise((resolve) => setTimeout(resolve, THINKING_MS)),
  ]);
  const ids = [series?.team1_id, series?.team2_id].filter((id): id is string => !!id);
  const { data: teams } = await supabase.from("teams").select("id, name, abbreviation").in("id", ids);

  let result: SimResult = evaluateBet(description, {
    scope,
    players,
    teams: (teams ?? []).map((t) => ({ id: t.id as string, name: t.name as string, tricode: t.abbreviation as string })),
  });

  if (result.kind === "PLAYER_NOT_IN_MATCH") {
    if (!options.confirmPlayerNotInMatch) {
      return { playerNotInMatch: `${result.player.firstName} ${result.player.familyName}` };
    }
    // Comme en production : accepté à 0 %, il perdra à la résolution.
    result = {
      kind: "CALCULATED", proba: 0, category: "PLAYER_PROP", player: result.player, teamId: null,
      stat: null, threshold: null, comparison: null,
    };
  }
  if (result.kind === "VAGUE" && !options.confirmVagueBet) {
    return { playerNotInMatch: null, vagueBet: result.question };
  }

  const calculated = result.kind === "CALCULATED" ? result : null;
  const { error } = await supabase.rpc("update_bet_structuration", {
    p_bet_id: betId,
    p_structured_player_name: calculated?.player ? `${calculated.player.firstName} ${calculated.player.familyName}` : null,
    p_structured_player_id: calculated?.player?.id ?? null,
    p_structured_team_id: calculated?.teamId ?? null,
    p_structured_duel: null,
    p_structured_combo: null,
    p_structured_period: null,
    p_structured_roster_split: null,
    p_structured_roster_count: null,
    p_structured_superlative: null,
    p_structured_technical_fouls_count: null,
    p_structured_last_basket: null,
    p_structured_block_on_player: null,
    p_structured_negation: false,
    p_stat: calculated?.stat ?? null,
    p_threshold: calculated?.threshold ?? null,
    p_comparison: calculated?.comparison ?? null,
    p_is_calculable: calculated !== null,
    p_calculated_proba: calculated?.proba ?? null,
    p_suggested_difficulty: calculated ? probaToDifficulty(calculated.proba) : null,
    p_category: calculated?.category ?? null,
    p_calculability_diagnosis: calculated
      ? null
      : buildCalculabilityDiagnosis({
          reason: scope === "SERIES" ? "SERIES_SCOPE_UNSUPPORTED" : "UNKNOWN_TYPE",
          rawText: description,
          route: "GENERAL",
          ai: { reasoning: "Évaluation simulée de la version de test." },
        }),
  });
  // Best-effort, comme l'évaluation réelle : le prono reste en file admin.
  if (error) console.warn(`[test-env] évaluation simulée non écrite (${error.code ?? "?"}).`);
  return nothing;
}
