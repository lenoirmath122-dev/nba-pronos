import { themeColors } from "@/lib/weeklyTheme/colors";
import styles from "./WeekLine.module.css";

/** Fine ligne aux couleurs des équipes de la semaine (décorative). */
export function WeekLine({ teams }: { teams: string[] }) {
  return (
    <div className={styles.line} aria-hidden="true">
      {teams.map((abbreviation) => (
        <span key={abbreviation} style={{ background: themeColors(abbreviation)?.edge }} />
      ))}
    </div>
  );
}
