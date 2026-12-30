import { Fragment } from "react";
import type { MatchDay } from "@/lib/queries/play";
import { MatchDayGroup } from "./MatchDayGroup";
import { WeekSeparator, type WeekStart } from "./WeekSeparator";
import styles from "./BeyondWindowSection.module.css";

type BeyondWindowSectionProps = {
  days: MatchDay[];
  maxBetPoints: number;
  /** Première nuit de chaque semaine à venir. */
  weekByNight: Record<string, WeekStart>;
};

// Matchs au-delà de la fenêtre glissante de 3 jours de l'écran "Matchs" --
// repli replié par défaut plutôt qu'affiché en continu (28/08/2026, demande
// explicite de l'utilisateur, alternative à une fenêtre plus large
// spécifique à NBA_CUP). <details>/<summary> natif, même patron que
// ValidationBetCard.tsx -- s'ouvre/se ferme sans handler dédié. Composant
// SERVEUR, aucun état à porter côté client.
export function BeyondWindowSection({ days, maxBetPoints, weekByNight }: BeyondWindowSectionProps) {
  const count = days.reduce((sum, day) => sum + day.matches.length, 0);
  return (
    <details className={styles.details}>
      <summary className={styles.summary}>Dans plus de 3 jours ({count})</summary>
      <div className={styles.list}>
        {days.map((day) => (
          <Fragment key={day.key}>
            {weekByNight[day.key] && <WeekSeparator {...weekByNight[day.key]} />}
            <MatchDayGroup day={day} maxBetPoints={maxBetPoints} />
          </Fragment>
        ))}
      </div>
    </details>
  );
}
