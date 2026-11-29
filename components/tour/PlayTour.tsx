"use client";

import { useMemo } from "react";
import { PLAY_TOUR_STEPS, visibleTourSteps } from "@/lib/tour/steps";
import { GuidedTour } from "./GuidedTour";

// Point de montage de la visite guidée dans la coquille (app/(app)/layout.tsx),
// pour les comptes ET les invités. Les étapes contiennent des fonctions
// (`when`) : elles sont donc filtrées ici, côté client, pas passées par le
// layout serveur.
export function PlayTour({ isGuest }: { isGuest: boolean }) {
  // hasLeagues / nbaCupActive : aucune étape du lot 2 ne s'en sert (le bracket
  // est une étape facultative, sautée quand BracketEntry ne pose pas son
  // repère) ; à alimenter au lot 3 pour l'étape « ligues ».
  const steps = useMemo(
    () => visibleTourSteps(PLAY_TOUR_STEPS, { isGuest, hasLeagues: false, nbaCupActive: false }),
    [isGuest]
  );
  return <GuidedTour steps={steps} isGuest={isGuest} />;
}
