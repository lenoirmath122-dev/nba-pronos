import type { DraftWeek } from "@/lib/drafts/schema";
import type { AdminWeek } from "@/lib/queries/admin-weekly-theme";

export type ThemeRow = {
  week_end_date: string;
  name: string;
  question: string;
  team_abbreviations: string[];
  status: "DRAFT" | "PUBLISHED";
};

/** Contenu d'une semaine à l'écran admin : la semaine créée, sinon ce qui avait
 *  été saisi dans le brouillon de lancement, sinon vide. */
export function fillWeek(weekEndDate: string, row?: ThemeRow, drafted?: DraftWeek): AdminWeek {
  if (row) {
    return { weekEndDate, name: row.name, question: row.question, teams: row.team_abbreviations, status: row.status };
  }
  if (drafted && (drafted.name.trim() || drafted.question.trim() || drafted.teams.length > 0)) {
    const { name, question, teams } = drafted;
    return { weekEndDate, name, question, teams, status: "TO_COMPLETE" };
  }
  return { weekEndDate, name: "", question: "", teams: [], status: "NONE" };
}
