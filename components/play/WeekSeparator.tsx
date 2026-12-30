import { WeekLine } from "@/components/ui/WeekLine";
import type { WeekTheme } from "@/lib/weeklyTheme/read";
import { weekRangeLabel } from "@/lib/weeklyTheme/week";
import styles from "./WeekSeparator.module.css";

export type WeekStart = { weekEndDate: string; theme: WeekTheme | null };

// Intertitre avant la première nuit d'une semaine à venir (30/12/2026) : sans
// lui, ses matchs semblent appartenir à la semaine du bandeau. Semaine pas
// encore publiée : dates seules, un brouillon ne se dévoile pas.
export function WeekSeparator({ weekEndDate, theme }: WeekStart) {
  const range = weekRangeLabel(weekEndDate);
  if (!theme) {
    return (
      <header className={`${styles.separator} ${styles.plain}`}>
        <h2 className={styles.name}>Semaine du {range.replace(" – ", " au ")}</h2>
      </header>
    );
  }
  const teams = theme.teams.map((team) => team.nickname).join(" · ");
  return (
    <header className={styles.separator}>
      <WeekLine teams={theme.teams.map((team) => team.abbreviation)} />
      {/* Sans nom saisi, le titre est déjà la liste des équipes. */}
      <p className={styles.meta}>{theme.name === teams ? range : `${range} · ${teams}`}</p>
      <h2 className={styles.name}>{theme.name}</h2>
    </header>
  );
}
