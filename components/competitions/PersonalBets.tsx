"use client";

import { createContext, useContext } from "react";

// Pronos perso coupés sur la compétition en cours : plus aucun bouton ni texte
// qui les propose. Hors du fournisseur, ils sont activés.

const PersonalBetsContext = createContext(true);

export function PersonalBetsProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  return <PersonalBetsContext.Provider value={enabled}>{children}</PersonalBetsContext.Provider>;
}

export const usePersonalBets = () => useContext(PersonalBetsContext);
