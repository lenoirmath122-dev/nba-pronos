"use client";

import { teamColorVars } from "@/lib/weeklyTheme/colors";
import { usePersonalBets } from "@/components/competitions/PersonalBets";
import { TeamLogo } from "@/components/ui/TeamLogo";
import { MarginStepper } from "@/components/play/MarginStepper";
import { emitTourEvent, TOUR_EVENTS, TOUR_TARGETS } from "@/lib/tour/steps";
import row from "@/components/play/UpcomingRow.module.css";
import bet from "@/components/play/MatchBetZone.module.css";
import {
  formatPronoRecap,
  marginQuestion,
  MARGIN_NEEDS_WINNER,
  teamNickname,
  VALIDATE_NEEDS_MARGIN,
} from "@/lib/labels/pronos";
import type { DemoPick } from "./GuidedTour";
import styles from "./DemoMatchCard.module.css";

// Match générique de la visite guidée : affiché par le guide (par-dessus la
// page) quand aucun match n'est pronostiquable (journée sans match, tout est
// commencé ou déjà validé). Même carte en trois étapes que /play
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
  maxBetPoints: number;
};

export function DemoMatchCard({ revealPicked, hidden, pick, onPick, maxBetPoints }: DemoMatchCardProps) {
  const { winner, margin } = pick;
  const personalBets = usePersonalBets();
  const shownWinner = winner ?? (revealPicked ? DEMO_TEAMS[0].id : null);
  const winnerTeam = DEMO_TEAMS.find((team) => team.id === shownWinner);
  const loserTeam = DEMO_TEAMS.find((team) => team.id !== shownWinner) ?? DEMO_TEAMS[1];
  const pickRecap =
    winnerTeam && margin !== null
      ? formatPronoRecap(winnerTeam.abbreviation, loserTeam.abbreviation, margin)
      : null;

  return (
    <div className={styles.wrap} data-tour-demo="" style={hidden ? { visibility: "hidden" } : undefined}>
      <div className={`${row.row} glass-card ${styles.card}`} data-tour={TOUR_TARGETS.matchCard}>
        <div className={row.header}>
          <p className={styles.tag}>Match d&apos;exemple · rien n&apos;est enregistré</p>

          <div className={row.pickStep}>
            <p className={row.stepLabel}>1 · Ton vainqueur</p>
            <div className={row.topRow}>
              <div className={row.teams} data-tour={TOUR_TARGETS.matchWinner}>
                {DEMO_TEAMS.map((team) => (
                  <button
                    key={team.id}
                    type="button"
                    className={
                      shownWinner === team.id ? `${row.teamButton} ${row.teamButtonSelected}` : row.teamButton
                    }
                    style={teamColorVars(team.abbreviation)}
                    aria-pressed={shownWinner === team.id}
                    aria-label={team.name}
                    onClick={() => {
                      onPick({ winner: team.id, margin });
                      emitTourEvent(TOUR_EVENTS.winnerPicked);
                    }}
                  >
                    <span className={row.teamButtonMain}>
                      <TeamLogo abbreviation={team.abbreviation} alt={team.name} size={32} />
                      <span className={row.teamLabel}>
                        {team.abbreviation}
                        <span className={row.teamName}>{teamNickname(team.name)}</span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className={winnerTeam ? row.pickStep : `${row.pickStep} ${row.stepInactive}`}>
            <p className={row.stepLabel}>2 · Écart de points</p>
            <p className={row.stepHint}>{winnerTeam ? marginQuestion(winnerTeam.name) : MARGIN_NEEDS_WINNER}</p>
            {winnerTeam && (
              <div className={row.stepperRow} data-tour={TOUR_TARGETS.matchMargin}>
                <MarginStepper
                  value={margin}
                  onChange={(next) => {
                    onPick({ winner: winnerTeam.id, margin: next });
                    if (next !== null) emitTourEvent(TOUR_EVENTS.marginPicked);
                  }}
                />
              </div>
            )}
          </div>

          {winnerTeam && (
            <div className={row.actionsStack} data-tour={TOUR_TARGETS.matchValidate}>
              {margin === null && <p className={row.reason}>{VALIDATE_NEEDS_MARGIN}</p>}
              <button type="button" className={row.primary} disabled>
                {pickRecap ? `Valider : ${pickRecap}` : "Valider mon prono"}
              </button>
            </div>
          )}

          {personalBets && (
            <div data-tour={TOUR_TARGETS.matchBet}>
              <div className={bet.zone}>
                <div className={bet.head}>
                  <span className={bet.label}>3 · Bonus facultatif : ton prono perso</span>
                  <span className={bet.meta}>jusqu&rsquo;à {maxBetPoints} pts</span>
                </div>
                <textarea
                  className={bet.textarea}
                  aria-label="Ton prono perso (exemple)"
                  placeholder="Ex. : un joueur des Celtics marque 30 points"
                  disabled
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
