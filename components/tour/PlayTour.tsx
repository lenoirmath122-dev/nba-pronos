"use client";

import { useMemo } from "react";
import { usePersonalBets } from "@/components/competitions/PersonalBets";
import { maxBetPoints } from "@/components/play/betSlot";
import type { CompetitionTypeValue } from "@/lib/scoring/engine";
import { hasBracketStep, PLAY_TOUR_STEPS, visibleTourSteps } from "@/lib/tour/steps";
import { GuidedTour } from "./GuidedTour";

// Point de montage de la visite guidée dans la coquille (app/(app)/layout.tsx),
// pour les comptes ET les invités. Les étapes contiennent des fonctions
// (`when`) : elles sont donc filtrées ici, côté client, pas passées par le
// layout serveur.
type PlayTourProps = { isGuest: boolean; competitionType: CompetitionTypeValue | null };

export function PlayTour({ isGuest, competitionType }: PlayTourProps) {
  const bracketAvailable = hasBracketStep(competitionType);
  const personalBets = usePersonalBets();
  // hasLeagues : aucune étape ne s'en sert (sans ligue, « Entre amis » se joue
  // sur un exemple quand LeagueScopeChips ne pose pas son repère).
  const steps = useMemo(
    () =>
      visibleTourSteps(PLAY_TOUR_STEPS, { isGuest, hasLeagues: false, bracketAvailable }).filter(
        (step) => personalBets || step.id !== "match-bet"
      ),
    [isGuest, bracketAvailable, personalBets]
  );
  // Sans compétition en cours : barème des pronos perso du Match du jour.
  return (
    <GuidedTour
      steps={steps}
      isGuest={isGuest}
      maxBetPoints={maxBetPoints(competitionType ?? "DAILY_MATCH")}
      // Seul le bracket NBA Cup vu dans le guide remplace la popup NBA Cup.
      marksBracketSeen={competitionType === "NBA_CUP"}
    />
  );
}
