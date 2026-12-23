import { TEAM_COLORS } from "@/lib/labels/teamColors";
import { isoWeekday } from "@/lib/recaps/period";
import { THEME_LIMITS } from "./limits";
import { currentWeekEndDate } from "./week";

export type ThemeInput = { weekEndDate: string; name: string; question: string; teams: string[] };

/** Saisie nettoyée, ou le message à montrer à l'admin. */
export function checkThemeInput(input: ThemeInput, nowMs: number): { value: ThemeInput } | { error: string } {
  const { weekEndDate } = input;
  const name = String(input.name ?? "").trim();
  const question = String(input.question ?? "").trim();
  const teams = (Array.isArray(input.teams) ? input.teams : []).filter(Boolean);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekEndDate) || Number.isNaN(Date.parse(weekEndDate)) || isoWeekday(weekEndDate) !== 1) {
    return { error: "Semaine invalide." };
  }
  if (weekEndDate < currentWeekEndDate(nowMs)) return { error: "Cette semaine est terminée." };
  if (!name || name.length > THEME_LIMITS.name) return { error: `Nom : de 1 à ${THEME_LIMITS.name} caractères.` };
  if (!question || question.length > THEME_LIMITS.question) {
    return { error: `Question : de 1 à ${THEME_LIMITS.question} caractères.` };
  }
  if (teams.length < 1 || teams.length > THEME_LIMITS.teams) return { error: "Choisis 1 à 3 équipes." };
  if (new Set(teams).size !== teams.length) return { error: "La même équipe est choisie deux fois." };
  if (teams.some((team) => !TEAM_COLORS[team])) return { error: "Équipe inconnue." };
  return { value: { weekEndDate, name, question, teams } };
}
