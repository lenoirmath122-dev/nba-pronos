"use client";

import chips from "@/components/play/LeagueScopeChips.module.css";
import { TOUR_TARGETS } from "@/lib/tour/steps";
import demo from "./DemoMatchCard.module.css";

// Ligues d'exemple de la visite guidée : un joueur sans ligue (ou un invité) n'a
// pas les puces de LeagueScopeChips. Purement visuel ; la bulle renvoie au
// bouton « Inviter un ami » (components/invite).

export function DemoLeagueRow({ hidden }: { hidden: boolean }) {
  return (
    <div className={demo.wrap} data-tour-demo="" style={hidden ? { visibility: "hidden" } : undefined}>
      <div className={`glass-card ${demo.card} ${demo.league}`} data-tour={TOUR_TARGETS.leagueScope}>
        <p className={demo.tag}>Exemple</p>
        <div className={chips.chips} aria-hidden="true">
          <span className={chips.chip}>Général</span>
          <span className={chips.chipActive}>Ma ligue</span>
        </div>
        <p className={demo.invite}>Pas encore de ligue ? « Inviter un ami »</p>
      </div>
    </div>
  );
}
