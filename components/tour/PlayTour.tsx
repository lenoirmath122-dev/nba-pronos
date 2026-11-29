"use client";

import { useMemo } from "react";
import { PLAY_TOUR_STEPS, visibleTourSteps } from "@/lib/tour/steps";
import { GuidedTour } from "./GuidedTour";

// Point de montage de la visite guidée dans la coquille (app/(app)/layout.tsx),
// pour les comptes ET les invités. Les étapes contiennent des fonctions
// (`when`) : elles sont donc filtrées ici, côté client, pas passées par le
// layout serveur.
export function PlayTour({ isGuest }: { isGuest: boolean }) {
  // hasLeagues / nbaCupActive : aucune étape ne s'en sert. Bracket et ligues
  // sont des étapes facultatives, sautées quand BracketEntry (hors NBA Cup) ou
  // LeagueScopeChips (aucune ligue) ne posent pas leur repère.
  const steps = useMemo(
    () => visibleTourSteps(PLAY_TOUR_STEPS, { isGuest, hasLeagues: false, nbaCupActive: false }),
    [isGuest]
  );
  return <GuidedTour steps={steps} isGuest={isGuest} />;
}
