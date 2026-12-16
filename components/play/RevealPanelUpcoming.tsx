import type { BetWithoutProno, OtherPrediction } from "@/lib/queries/play";
import { ShowcaseChip } from "@/components/badges/ShowcaseProvider";
import { PlayerLink } from "@/components/ui/PlayerLink";
import styles from "./RevealPanelUpcoming.module.css";

// Panneau "valider = voir" (§8 SPEC_ECRAN_MATCHS) — sans "use client" propre,
// rendu dans la popup de ParticipationTrigger (14/09/2026, ex-rendu direct
// par UpcomingRowForm avant sa fusion dans UpcomingRow.tsx). Le nombre de
// participants est TOUJOURS affiché (sans dénominateur ni liste des absents,
// audit UX du 16/12/2026) ; le détail nominatif (others) n'arrive que si
// isRevealed — il est déjà VIDE côté serveur quand ce n'est pas le cas
// (lib/queries/play.ts), ce composant ne filtre rien.
type RevealPanelProps = {
  isRevealed: boolean;
  predictedCount: number;
  eligibleCount: number;
  others: OtherPrediction[];
  absentees: string[];
  betsWithoutProno?: BetWithoutProno[];
};

export function RevealPanelUpcoming({
  isRevealed,
  predictedCount,
  others,
  betsWithoutProno = [],
}: RevealPanelProps) {
  return (
    <div className={styles.panel}>
      <p className={styles.counter}>
        {predictedCount === 0 ? (
          "Aucun joueur n’a encore pronostiqué"
        ) : (
          <>
            <span className={styles.counterNumbers}>{predictedCount}</span>{" "}
            {predictedCount === 1 ? "joueur a" : "joueurs ont"} déjà pronostiqué
          </>
        )}
      </p>

      {!isRevealed ? <p className={styles.locked}>Valide ton prono pour voir ceux des autres.</p> : null}

      {betsWithoutProno.length > 0 && (
        <ul className={styles.list}>
          {betsWithoutProno.map((b) => (
            <li key={b.userId} className={styles.item}>
              <PlayerLink userId={b.userId} pseudo={b.pseudo} className={styles.pseudo} />
              <ShowcaseChip userId={b.userId} />
              <span className={styles.bet}>{b.description}</span>
            </li>
          ))}
        </ul>
      )}

      {isRevealed && others.length > 0 && (
        <ul className={styles.list}>
          {others.map((other) => (
            <li
              key={other.userId}
              className={other.isInactive ? `${styles.item} ${styles.itemInactive}` : styles.item}
            >
              <PlayerLink userId={other.userId} pseudo={other.pseudo} className={styles.pseudo} />
              <ShowcaseChip userId={other.userId} />
              <span className={styles.pick}>
                {/* "+" pas "−" (22/08/2026, même correctif que
                    PredictionSummary.tsx) : margin est toujours l'écart
                    de victoire, jamais un déficit. */}
                {other.teamAbbreviation} +{other.margin}
              </span>
              {other.adminCorrection && (
                <span className={styles.correctedBadge}>
                  Saisi par {other.adminCorrection.adminName} à la demande de {other.pseudo}
                  {other.adminCorrection.reason ? ` — ${other.adminCorrection.reason}` : ""}
                </span>
              )}
              {other.isInactive && <span className={styles.inactiveTag}>inactif</span>}
              {other.bet && <span className={styles.bet}>{other.bet}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
