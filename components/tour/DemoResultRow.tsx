"use client";

import { TOUR_TARGETS } from "@/lib/tour/steps";
import { MATCH_WINNER_POINTS, MARGIN_BONUS_DISPLAY_TIERS } from "@/lib/scoring/engine";
import { MatchAffiche } from "@/components/play/MatchAffiche";
import demo from "./DemoMatchCard.module.css";
import styles from "./DemoResultRow.module.css";

// Rang Résultats d'exemple de la visite guidée : affiché par le guide quand
// /play/results n'a encore aucun match terminé. Purement visuel, rien n'est lu
// ni enregistré. Score et prono fixes : vainqueur juste, écart à 2 points
// (palier « 1-2 pts »), points calculés avec le vrai barème.

const HOME = { id: "demo-home", abbreviation: "BOS", name: "Boston Celtics" };
const AWAY = { id: "demo-away", abbreviation: "LAL", name: "Los Angeles Lakers" };
const MARGIN_BONUS = MARGIN_BONUS_DISPLAY_TIERS[1]?.points ?? 0;

export function DemoResultRow({ hidden }: { hidden: boolean }) {
  return (
    <div className={demo.wrap} data-tour-demo="" style={hidden ? { visibility: "hidden" } : undefined}>
      <div className={`glass-card ${demo.card} ${styles.row}`} data-tour={TOUR_TARGETS.resultRow}>
        <p className={demo.tag}>Match d&apos;exemple</p>
        <div className={styles.header}>
          <span className={styles.final}>Terminé</span>
          <span className={styles.score}>112 – 104</span>
          <MatchAffiche home={HOME} away={AWAY} />
        </div>
        <div className={styles.band}>
          <span>
            Ton prono : <strong>BOS de 6</strong>
          </span>
          <span className={styles.points}>+{MATCH_WINNER_POINTS + MARGIN_BONUS} pts</span>
        </div>
      </div>
    </div>
  );
}
