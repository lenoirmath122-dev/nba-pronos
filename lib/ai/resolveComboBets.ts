import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { recomputeBet } from "@/lib/scoring/recompute";
import { STAT_LABELS_FR, type StatCode } from "./statCodes";
import { COMBO_WIN_STAT, COMBO_MARGIN_STAT, COMBO_STARTER_STAT, COMBO_QUARTERS_WON_STAT, periodOfComboWinStat, TEAM_STAT_LABELS_FR, type TeamStatCode } from "./teamStatCodes";
import { computePeriodTeamOutcome, type MatchPeriodRow } from "./resolvePeriodBets";
import { type ResolveBetsSummary, type BoxScoreRow, type SupabaseServiceClient, rowStatValue, teamRowsValue, computeOutcome, resolveNbaGameId, resolveNbaTeamId, isBoxScoreSynced, formatActualStatReason } from "./resolveBetsShared";

type ComboConditionRow = {
  kind: "PLAYER" | "TEAM";
  player_ids: number[] | null;
  team_id: string | null;
  stats: string[];
  threshold: number | null;
  comparison: "OVER" | "UNDER";
};

type ComboConditionGroup = { or: ComboConditionRow[] };

type StructuredCombo = { conditions: ComboConditionGroup[] };

/** Issue d'une condition + la vraie valeur, en clair, pour la justification
 *  affichée au joueur (« Perdu » + ce texte, 23/11/2026, retour de
 *  Leopoldinho) -- même esprit que formatActualStatReason() des paris
 *  simples : la valeur réelle, sans répéter le seuil. */
type ConditionResult = { satisfied: boolean | null; note?: string };

const GENERIC_COMBO_REASON = (groups: number) =>
  `Résolu automatiquement via les statistiques officielles du match (${groups} groupes).`;

async function playerDisplayName(supabase: SupabaseServiceClient, playerId: number): Promise<string> {
  const { data } = await supabase
    .from("stats_joueurs")
    .select("first_name, family_name")
    .eq("player_id", playerId)
    .limit(1)
    .maybeSingle<{ first_name: string | null; family_name: string | null }>();
  const name = [data?.first_name, data?.family_name].filter(Boolean).join(" ").trim();
  return name || "Le joueur";
}

async function teamDisplayName(supabase: SupabaseServiceClient, teamId: string | null): Promise<string> {
  if (!teamId) return "L'équipe";
  const { data } = await supabase
    .from("teams")
    .select("abbreviation, name")
    .eq("id", teamId)
    .maybeSingle<{ abbreviation: string | null; name: string | null }>();
  return data?.abbreviation || data?.name || "L'équipe";
}

function statsLabel(stats: string[]): string {
  return stats.map((s) => STAT_LABELS_FR[s as StatCode] ?? TEAM_STAT_LABELS_FR[s as TeamStatCode] ?? s).join(" + ");
}

function didNotPlayNote(names: string[]): string {
  return `${names.join(" et ")} n'${names.length > 1 ? "ont" : "a"} pas joué.`;
}

type EligibleComboBetRow = {
  id: string;
  match_id: string | null;
  structured_combo: StructuredCombo | null;
};

/** Valeur réelle (true/false/null) d'UNE condition combo pour le match
 *  résolu (24/08/2026, GAPS_OUVERTS.md, chantier combo). 2 chemins, MÊME
 *  dispatch que _condition_proba() côté service (supabase_context.py) :
 *  - SIMPLE (1 entité, 1 stat) : réutilise TEL QUEL computeOutcome() --
 *    couverture complète (dd/td, pourcentages, comptées), déjà éprouvée
 *    pour les paris PLAYER classiques.
 *  - SOMME (plusieurs entités et/ou plusieurs stats) : additionne les
 *    valeurs brutes (stats comptées uniquement, déjà garanti côté
 *    structuration -- structureAndScoreBet.ts/supabase_context.py).
 *  null si les stats ne sont pas encore synchronisées pour ce match ;
 *  false si elles le sont mais qu'un joueur nommé n'a pas joué (p3-15,
 *  cf. isBoxScoreSynced()). */
async function resolveComboConditionSatisfied(
  supabase: SupabaseServiceClient, condition: ComboConditionRow, gameId: string, matchId: string
): Promise<ConditionResult> {
  // Vainqueur du match (S4) : lit le score final de matches, pas le box score.
  const isMargin = condition.kind === "TEAM" && condition.stats.length === 1 && condition.stats[0] === COMBO_MARGIN_STAT;
  if (condition.kind === "TEAM" && condition.stats.length === 1 && (condition.stats[0] === COMBO_WIN_STAT || isMargin)) {
    const { data: match } = await supabase
      .from("matches")
      .select("home_team_id, away_team_id, home_score, away_score")
      .eq("id", matchId)
      .maybeSingle<{ home_team_id: string | null; away_team_id: string | null; home_score: number | null; away_score: number | null }>();
    if (!match || match.home_score === null || match.away_score === null) return { satisfied: null };
    const isHome = condition.team_id === match.home_team_id;
    if (!isHome && condition.team_id !== match.away_team_id) return { satisfied: null };
    const own = isHome ? match.home_score : match.away_score;
    const opp = isHome ? match.away_score : match.home_score;
    const team = await teamDisplayName(supabase, condition.team_id);
    const result = `${team} a ${own > opp ? "gagné" : "perdu"} ${own}-${opp}`;
    if (isMargin) {
      if (condition.threshold === null) return { satisfied: null };
      const margin = own - opp;
      return {
        satisfied: condition.comparison === "UNDER" ? margin < condition.threshold : margin > condition.threshold,
        note: `${result} (écart ${margin > 0 ? "+" : ""}${margin}).`,
      };
    }
    const wins = own > opp;
    return { satisfied: condition.comparison === "UNDER" ? !wins : wins, note: `${result}.` };
  }
  // Période d'équipe (S4 fin) : quarts-temps remportés / remporte une période,
  // lus dans matches.quarter_scores comme le pari période.
  if (condition.kind === "TEAM" && condition.stats.length === 1) {
    const stat = condition.stats[0];
    const period = periodOfComboWinStat(stat);
    if (stat === COMBO_QUARTERS_WON_STAT || period) {
      const { data: match } = await supabase
        .from("matches")
        .select("id, status, home_team_id, away_team_id, home_score, away_score, quarter_scores")
        .eq("id", matchId)
        .maybeSingle<MatchPeriodRow>();
      if (!match || !match.quarter_scores) return { satisfied: null };
      const isHome = condition.team_id === match.home_team_id;
      if (!isHome && condition.team_id !== match.away_team_id) return { satisfied: null };
      const outcome = period
        ? computePeriodTeamOutcome(period.startsWith("Q") ? "QUARTER_WINNER" : "HALF_WINNER", period, isHome, null, null, null, match)
        : computePeriodTeamOutcome("QUARTERS_WON_COUNT", null, isHome, false, condition.threshold, condition.comparison, match);
      if (!outcome) return { satisfied: null };
      return { satisfied: period && condition.comparison === "UNDER" ? !outcome.won : outcome.won };
    }
  }
  const isSimple = condition.kind === "TEAM"
    ? condition.stats.length === 1
    : condition.stats.length === 1 && (condition.player_ids?.length ?? 0) === 1;

  if (condition.kind === "PLAYER" && isSimple) {
    const playerId = condition.player_ids?.[0];
    if (!playerId) return { satisfied: null };
    const who = await playerDisplayName(supabase, playerId);
    const didNotPlay = async (): Promise<ConditionResult> =>
      (await isBoxScoreSynced(supabase, gameId)) ? { satisfied: false, note: didNotPlayNote([who]) } : { satisfied: null };
    // Titulaire ou remplaçant (S8) : position non vide = titulaire. Pas de
    // ligne = le joueur n'a pas joué (condition fausse) ou box score pas encore importé.
    if (condition.stats[0] === COMBO_STARTER_STAT) {
      const { data: startRows } = await supabase
        .from("stats_box_scores")
        .select("position")
        .eq("game_id", gameId)
        .eq("player_id", playerId);
      if (!startRows || startRows.length === 0) return didNotPlay();
      const started = Boolean((startRows[0] as { position: string | null }).position);
      return {
        satisfied: condition.comparison === "UNDER" ? !started : started,
        note: started ? `${who} était titulaire.` : `${who} est sorti du banc.`,
      };
    }
    const { data: rows } = await supabase
      .from("stats_box_scores")
      .select("minutes, pts, reb, ast, fg3m, stl, blk, ftm, fta, fgm, fga, fg3a, oreb, plus_minus, technical_fouls, tov, pf")
      .eq("game_id", gameId)
      .eq("player_id", playerId);
    if (!rows || rows.length === 0) return didNotPlay();
    const stat = condition.stats[0] as StatCode;
    const box = rows[0] as BoxScoreRow;
    return { satisfied: computeOutcome(stat, condition.threshold, condition.comparison, box), note: formatActualStatReason(who, stat, box) };
  }

  let total = 0;
  let subject: string;
  if (condition.kind === "PLAYER") {
    const playerIds = [...new Set(condition.player_ids ?? [])];
    if (playerIds.length === 0) return { satisfied: null };
    const names = await Promise.all(playerIds.map((id) => playerDisplayName(supabase, id)));
    subject = names.length === 1 ? `${names[0]} a terminé avec` : `${names.join(" et ")} ont cumulé`;
    const { data: rows } = await supabase
      .from("stats_box_scores")
      .select("player_id, minutes, pts, reb, ast, fg3m, stl, blk, ftm, fta, fgm, fga, fg3a, oreb, plus_minus, tov, pf")
      .eq("game_id", gameId)
      .in("player_id", playerIds);
    if (!rows || rows.length === 0) {
      return (await isBoxScoreSynced(supabase, gameId)) ? { satisfied: false, note: didNotPlayNote(names) } : { satisfied: null };
    }
    // Box score importé (au moins un des joueurs a une ligne) mais un
    // joueur nommé manque : il n'a pas joué, la condition est fausse
    // (p3-15) -- avant, sa part comptait silencieusement pour 0.
    if (rows.length < playerIds.length) {
      const present = new Set((rows as { player_id?: number }[]).map((r) => r.player_id));
      const absent = playerIds.flatMap((id, i) => (present.has(id) ? [] : [names[i]]));
      return { satisfied: false, note: absent.length > 0 ? didNotPlayNote(absent) : "Un des joueurs visés n'a pas joué." };
    }
    for (const r of rows as Record<string, unknown>[]) {
      for (const s of condition.stats) total += rowStatValue(s, r);
    }
  } else {
    const nbaTeamId = condition.team_id ? await resolveNbaTeamId(supabase, condition.team_id) : null;
    if (nbaTeamId === null) return { satisfied: null };
    subject = `${await teamDisplayName(supabase, condition.team_id)} a terminé avec`;
    const { data: rows } = await supabase
      .from("stats_box_scores")
      .select("pts, reb, ast, fg3m, stl, blk, ftm, fta, fgm, fga, fg3a, oreb, plus_minus, tov, pf")
      .eq("game_id", gameId)
      .eq("team_id", nbaTeamId);
    if (!rows || rows.length === 0) return { satisfied: null };
    for (const s of condition.stats) {
      const value = teamRowsValue(s, rows as Record<string, unknown>[]);
      if (value === null) return { satisfied: null };
      total += value;
    }
  }
  if (condition.threshold === null) return { satisfied: null };
  const isPct = ["ft", "fg", "fg3", "fg2"].includes(condition.stats[0]);
  return {
    satisfied: condition.comparison === "UNDER" ? total < condition.threshold : total > condition.threshold,
    note: `${subject} ${isPct ? Number((total * 100).toFixed(1)) : total} ${statsLabel(condition.stats)}.`,
  };
}

/** Valeur réelle (true/false/null) d'UN GROUPE combo -- étape 7 du plan de
 *  reprise post-audit (25/08/2026, GAPS_OUVERTS.md, "OU imbriqué dans un
 *  ET"). 1 seule condition dans le groupe : comportement INCHANGÉ (délègue
 *  directement à resolveComboConditionSatisfied()). 2+ conditions : le
 *  groupe est VRAI dès qu'UNE SEULE condition l'est (court-circuite sur le
 *  premier true trouvé, même esprit que le court-circuit du ET global sur
 *  le premier false) -- NULL (données pas encore synchronisées) seulement
 *  si AUCUNE condition n'est trouvée vraie ET qu'au moins une reste
 *  incomplète (une donnée manquante ne peut jamais, à elle seule, faire
 *  perdre un groupe OU si une autre condition du même groupe est déjà
 *  confirmée vraie). */
async function resolveComboGroupSatisfied(
  supabase: SupabaseServiceClient, group: ComboConditionGroup, gameId: string, matchId: string
): Promise<{ satisfied: boolean | null; notes: string[] }> {
  let sawIncomplete = false;
  const notes: string[] = [];
  for (const condition of group.or) {
    const { satisfied, note } = await resolveComboConditionSatisfied(supabase, condition, gameId, matchId);
    // Groupe gagné : seule la condition qui l'a fait gagner est citée.
    if (satisfied === true) return { satisfied: true, notes: note ? [note] : [] };
    if (satisfied === null) sawIncomplete = true;
    if (note) notes.push(note);
  }
  return { satisfied: sawIncomplete ? null : false, notes };
}

/** Chantier combo (24/08/2026, GAPS_OUVERTS.md ; étendu étape 7,
 *  25/08/2026, "OU imbriqué dans un ET") -- résolution des paris COMBO (ET
 *  de N GROUPES, structured_combo JSONB -- même colonne que le chantier
 *  d'origine, migration 20260824100000, juste une forme imbriquée en plus
 *  à l'intérieur -- aucune nouvelle migration nécessaire). Même limite
 *  MATCH uniquement que les autres resolvers. Court-circuite dès le 1er
 *  GROUPE FAUX (le combo est perdu, peu importe
 *  que les groupes suivants aient des stats synchronisées ou non) --
 *  résout les paris perdus plus vite sans attendre des données qui ne
 *  changeront pas l'issue. */
export async function resolveCalculableComboBets(): Promise<ResolveBetsSummary> {
  const supabase = getServiceClient();
  const summary: ResolveBetsSummary = { resolved: [], skipped: [] };

  const { data: betsData } = await supabase
    .from("bets")
    .select("id, match_id, structured_combo")
    .eq("scope", "MATCH")
    .eq("is_calculable", true)
    .eq("status", "VALIDATED")
    .not("structured_combo", "is", null);
  const bets = (betsData ?? []) as EligibleComboBetRow[];
  if (bets.length === 0) return summary;

  const matchIds = [...new Set(bets.map((b) => b.match_id).filter((id): id is string => id !== null))];
  const { data: matchesData } = await supabase.from("matches").select("id, status").in("id", matchIds);
  const finishedMatchIds = new Set(
    (matchesData ?? []).filter((m) => m.status === "FINISHED").map((m) => m.id as string)
  );

  const { data: pendingCorrections } = await supabase
    .from("correction_requests")
    .select("target_bet_id")
    .eq("status", "PENDING")
    .in(
      "target_bet_id",
      bets.map((b) => b.id)
    );
  const contestedBetIds = new Set((pendingCorrections ?? []).map((r) => r.target_bet_id as string));

  for (const bet of bets) {
    if (!bet.match_id || !finishedMatchIds.has(bet.match_id)) {
      summary.skipped.push({ betId: bet.id, reason: "match pas encore terminé" });
      continue;
    }
    if (contestedBetIds.has(bet.id)) {
      summary.skipped.push({ betId: bet.id, reason: "requête de correction en attente" });
      continue;
    }
    if (!bet.structured_combo || bet.structured_combo.conditions.length === 0) {
      summary.skipped.push({ betId: bet.id, reason: "combo structuré manquant" });
      continue;
    }

    const gameId = await resolveNbaGameId(supabase, bet.match_id);
    if (!gameId) {
      summary.skipped.push({ betId: bet.id, reason: "match NBA correspondant introuvable" });
      continue;
    }

    let allSatisfied = true;
    let incomplete = false;
    const notes: string[] = [];
    for (const group of bet.structured_combo.conditions) {
      const { satisfied, notes: groupNotes } = await resolveComboGroupSatisfied(supabase, group, gameId, bet.match_id);
      notes.push(...groupNotes);
      if (satisfied === null) {
        incomplete = true;
        break;
      }
      if (!satisfied) {
        allSatisfied = false;
        break;
      }
    }
    if (incomplete) {
      summary.skipped.push({ betId: bet.id, reason: "pas encore de stats synchronisées pour ce combo" });
      continue;
    }

    const outcome: "WON" | "LOST" = allSatisfied ? "WON" : "LOST";

    const { data: updated } = await supabase
      .from("bets")
      .update({
        status: outcome,
        resolution_reason: notes.length > 0 ? notes.join(" ") : GENERIC_COMBO_REASON(bet.structured_combo.conditions.length),
        resolved_at: new Date().toISOString(),
        resolved_by_admin_id: null,
      })
      .eq("id", bet.id)
      .eq("status", "VALIDATED")
      .select("id")
      .maybeSingle();
    if (!updated) {
      summary.skipped.push({ betId: bet.id, reason: "déjà résolu entre-temps (concurrence)" });
      continue;
    }

    await recomputeBet(bet.id);
    summary.resolved.push({ betId: bet.id, outcome });
  }

  return summary;
}

