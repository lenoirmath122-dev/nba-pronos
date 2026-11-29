"use client";

import { TeamLogo } from "@/components/ui/TeamLogo";
import { MarginStepper } from "@/components/play/MarginStepper";
import { emitTourEvent, TOUR_EVENTS, TOUR_TARGETS } from "@/lib/tour/steps";
import row from "@/components/play/UpcomingRow.module.css";
import type { DemoPick } from "./GuidedTour";
import styles from "./DemoMatchCard.module.css";

// Match générique de la visite guidée : affiché par le guide (par-dessus la
// page) quand aucun match n'est pronostiquable (journée sans match, tout est
// commencé ou déjà validé). Même apparence que la carte de /play
// (UpcomingRow.module.css, MarginStepper), mêmes repères `data-tour` et mêmes
// événements, mais RIEN n'est enregistré : aucun appel serveur ici.

const DEMO_TEAMS = [
  { id: "demo-home", abbreviation: "BOS", name: "Boston Celtics" },
  { id: "demo-away", abbreviation: "LAL", name: "Los Angeles Lakers" },
] as const;

type DemoMatchCardProps = {
  /** Reprise d'une étape après le choix du vainqueur : la carte l'affiche déjà fait. */
  revealPicked: boolean;
  hidden: boolean;
  /** Vainqueur et écart choisis, gardés par le guide d'une étape à l'autre (« Retour » compris). */
  pick: DemoPick;
  onPick: (pick: DemoPick) => void;
};

export function DemoMatchCard({ revealPicked, hidden, pick, onPick }: DemoMatchCardProps) {
  const { winner, margin } = pick;
  const shownWinner = winner ?? (revealPicked ? DEMO_TEAMS[0].id : null);

  return (
    <div className={styles.wrap} style={hidden ? { visibility: "hidden" } : undefined}>
      <div className={`${row.row} glass-card ${styles.card}`} data-tour={TOUR_TARGETS.matchCard}>
        <div className={row.header}>
          <p className={styles.tag}>Match d&apos;exemple · rien n&apos;est enregistré</p>
          <div className={row.topRow}>
            <div className={row.teams} data-tour={TOUR_TARGETS.matchWinner}>
              {DEMO_TEAMS.map((team) => (
                <button
                  key={team.id}
                  type="button"
                  className={
                    shownWinner === team.id ? `${row.teamButton} ${row.teamButtonSelected}` : row.teamButton
                  }
                  aria-pressed={shownWinner === team.id}
                  aria-label={team.name}
                  onClick={() => {
                    onPick({ winner: team.id, margin });
                    emitTourEvent(TOUR_EVENTS.winnerPicked);
                  }}
                >
                  <span className={row.teamButtonMain}>
                    <TeamLogo abbreviation={team.abbreviation} alt={team.name} size={32} />
                    {team.abbreviation}
                  </span>
                </button>
              ))}
            </div>
            {shownWinner !== null && (
              <div className={row.stepperRow} data-tour={TOUR_TARGETS.matchMargin}>
                <MarginStepper
                  value={margin}
                  onChange={(next) => {
                    onPick({ winner: shownWinner, margin: next });
                    if (next !== null) emitTourEvent(TOUR_EVENTS.marginPicked);
                  }}
                />
              </div>
            )}
          </div>
          {shownWinner !== null && (
            <div className={row.actions} data-tour={TOUR_TARGETS.matchValidate}>
              <button type="button" className={row.secondary} disabled>
                Enregistrer le brouillon
              </button>
              <button type="button" className={row.primary} disabled>
                Valider le prono
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
