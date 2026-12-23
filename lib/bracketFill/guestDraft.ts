import type { CompetitionType } from "@/lib/competitions/types";
import type { BetSeriesFormat, BracketFillData, GuestBracketStructure } from "@/lib/queries/bracket-fill";
import { computeCandidateTeamIds, type CascadeSeriesRow } from "./cascade";

// Bracket rempli en invité (NBA Cup, et playoffs depuis le 22/12/2026 :
// vainqueur et score de série). Chantier (chantier du 28/11/2026,
// Cadrage/Suivi/chantiers/CHANTIER_BRACKET_INVITE.md) : les choix du visiteur
// vivent dans SON navigateur (localStorage), rien en base. À la validation, la
// modale de compte s'ouvre ; après inscription, la reprise
// (components/bracket-fill/GuestBracketReplay.tsx) les enregistre dans l'ordre
// des tours, puis le joueur valide LUI-MÊME (jamais de validateBracket auto).
// Module PUR : stockage, cascade et ordre d'enregistrement testés sans navigateur.

export const BRACKET_DRAFT_PREFIX = "pb.bracketDraft.v1:";
export const BRACKET_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** seriesId → équipe choisie comme vainqueur. */
export type GuestPicks = Record<string, string>;

/** seriesId → score de série choisi (playoffs seulement). */
export type GuestScores = Record<string, BetSeriesFormat>;

const SCORE_FORMATS: readonly string[] = ["4-0", "4-1", "4-2", "4-3"];

/** Clé par compétition : un brouillon d'une autre Cup ne fuit jamais. */
export function bracketDraftKey(competitionId: string): string {
  return BRACKET_DRAFT_PREFIX + competitionId;
}

export function serializeBracketDraft(
  competitionId: string,
  picks: GuestPicks,
  nowMs: number,
  scores: GuestScores = {}
): string {
  return JSON.stringify({ competitionId, picks, scores, updatedAt: nowMs });
}

/** Marque le brouillon comme « en cours d'enregistrement sur un compte » : si la
 *  page est fermée au milieu, la reprise continue au lieu de croire que le
 *  compte avait déjà un bracket. Un nouveau choix en invité retire la marque. */
export function markReplayStarted(raw: string): string {
  return JSON.stringify({ ...(JSON.parse(raw) as object), replayStarted: true });
}

export function isReplayStarted(raw: string | null): boolean {
  if (!raw) return false;
  try {
    return (JSON.parse(raw) as { replayStarted?: unknown } | null)?.replayStarted === true;
  } catch {
    return false;
  }
}

export type ReplayDecision = "save" | "offer" | "keep";

/** Que faire du brouillon à l'ouverture du bracket par un connecté ?
 *  - save : retour de « Valider » (requested), ou enregistrement interrompu ;
 *  - offer : connecté autrement (l'appareil peut être partagé) → on demande ;
 *  - keep : le compte a déjà son propre bracket → on le garde. */
export function decideReplay(
  saved: Record<string, string | null>,
  picks: GuestPicks,
  options: { requested: boolean; replayStarted: boolean }
): ReplayDecision {
  const savedPicks = Object.entries(saved).filter(([, winner]) => winner !== null);
  if (savedPicks.length === 0) return options.requested || options.replayStarted ? "save" : "offer";
  return options.replayStarted && savedPicks.every(([id, winner]) => picks[id] === winner) ? "save" : "keep";
}

/** Scores du même brouillon (mêmes contrôles de compétition et d'âge). */
export function parseBracketDraftScores(raw: string | null, competitionId: string, nowMs: number): GuestScores {
  const picks = parseBracketDraft(raw, competitionId, nowMs);
  if (!raw || Object.keys(picks).length === 0) return {};
  const { scores } = JSON.parse(raw) as { scores?: unknown };
  if (typeof scores !== "object" || scores === null) return {};
  const clean: GuestScores = {};
  for (const [seriesId, format] of Object.entries(scores)) {
    if (picks[seriesId] && typeof format === "string" && SCORE_FORMATS.includes(format)) {
      clean[seriesId] = format as BetSeriesFormat;
    }
  }
  return clean;
}

export function parseBracketDraft(raw: string | null, competitionId: string, nowMs: number): GuestPicks {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof data !== "object" || data === null) return {};
  const { competitionId: id, picks, updatedAt } = data as Record<string, unknown>;
  if (id !== competitionId) return {};
  if (typeof updatedAt !== "number" || nowMs - updatedAt > BRACKET_DRAFT_MAX_AGE_MS) return {};
  if (typeof picks !== "object" || picks === null) return {};
  const clean: GuestPicks = {};
  for (const [seriesId, teamId] of Object.entries(picks)) {
    if (typeof teamId === "string" && teamId.length > 0 && teamId.length <= 64 && seriesId.length <= 64) {
      clean[seriesId] = teamId;
    }
  }
  return clean;
}

function picksMap(picks: GuestPicks): Map<string, string | null> {
  return new Map(Object.entries(picks));
}

/** Retire les choix devenus impossibles (série inconnue, ou vainqueur qui
 *  n'est plus candidat après un changement en amont), jusqu'à stabilité. */
export function prunePicks(series: CascadeSeriesRow[], picks: GuestPicks, type: CompetitionType): GuestPicks {
  const known = new Set(series.map((s) => s.id));
  let current: GuestPicks = Object.fromEntries(Object.entries(picks).filter(([id]) => known.has(id)));
  for (let i = 0; i <= series.length; i++) {
    const candidates = computeCandidateTeamIds(series, picksMap(current), type);
    const next: GuestPicks = {};
    let changed = false;
    for (const [seriesId, teamId] of Object.entries(current)) {
      const c = candidates.get(seriesId);
      if (c && c.teamAId && c.teamBId && (teamId === c.teamAId || teamId === c.teamBId)) next[seriesId] = teamId;
      else changed = true;
    }
    current = next;
    if (!changed) break;
  }
  return current;
}

/** Un tap sur une équipe : pose le choix puis fait tomber l'aval incompatible. */
export function applyGuestPick(
  series: CascadeSeriesRow[],
  picks: GuestPicks,
  seriesId: string,
  teamId: string,
  type: CompetitionType
): GuestPicks {
  return prunePicks(series, { ...picks, [seriesId]: teamId }, type);
}

/** Choix dans l'ordre où le serveur les accepte : tours dans l'ordre de
 *  `rounds` (quarts, demies, finale, déjà triés par getBracketFillData), car
 *  saveBracketPick refuse une série dont les candidats ne sont pas encore
 *  connus en base. Séries inconnues ignorées. */
export function picksInSaveOrder(
  rounds: { series: { seriesId: string }[] }[],
  picks: GuestPicks,
  scores: GuestScores = {}
): { seriesId: string; winnerTeamId: string; scoreFormat: BetSeriesFormat | null }[] {
  const ordered: { seriesId: string; winnerTeamId: string; scoreFormat: BetSeriesFormat | null }[] = [];
  for (const round of rounds) {
    for (const { seriesId } of round.series) {
      const winnerTeamId = picks[seriesId];
      if (winnerTeamId) ordered.push({ seriesId, winnerTeamId, scoreFormat: scores[seriesId] ?? null });
    }
  }
  return ordered;
}

/** Données de l'arbre recalculées avec les choix du navigateur (même forme
 *  que pour un connecté, rendue par FillPosterView). */
export function withGuestPicks(
  data: BracketFillData,
  structure: GuestBracketStructure,
  picks: GuestPicks,
  scores: GuestScores = {}
): BracketFillData {
  const candidates = computeCandidateTeamIds(structure.series, picksMap(picks), data.competitionType);
  const team = (id: string | null) => {
    const t = id ? structure.teams[id] : undefined;
    return id && t ? { teamId: id, abbreviation: t.abbreviation, name: t.name } : null;
  };
  const rounds = data.rounds.map((round) => ({
    ...round,
    series: round.series.map((s) => {
      const c = candidates.get(s.seriesId) ?? { teamAId: null, teamBId: null };
      const teamA = team(c.teamAId);
      const teamB = team(c.teamBId);
      return {
        ...s,
        teamA,
        teamB,
        isSelectable: teamA !== null && teamB !== null,
        myPick: { winnerTeamId: picks[s.seriesId] ?? null, scoreFormat: scores[s.seriesId] ?? null },
      };
    }),
  }));
  // Même définition de « rempli » que pour un connecté (lib/queries/bracket-fill.ts).
  const filledCount = Object.keys(picks).filter((id) => data.competitionType === "NBA_CUP" || scores[id]).length;
  return { ...data, rounds, filledCount };
}
