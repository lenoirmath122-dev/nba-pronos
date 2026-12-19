"use client";

import { useSyncExternalStore } from "react";

// « Revoir le Journal » (onglet Actualité, 19/12/2026). Le watcher, monté dans le
// layout, publie ici s'il a une édition à montrer et écoute les demandes de
// réouverture ; le bouton, dans la page, lit la disponibilité et envoie la demande.
// Petit magasin de module : le watcher et la page ne partagent aucun provider.

type Listener = () => void;

let available = false;
let opener: (() => void) | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Côté watcher : une édition est (ou n'est plus) disponible ; `open` la rouvre. */
export function setJournalReopener(open: (() => void) | null) {
  opener = open;
  const next = open !== null;
  if (next !== available) {
    available = next;
    emit();
  }
}

/** Côté bouton : vrai quand une édition peut être rouverte. */
export function useCanReopenJournal(): boolean {
  return useSyncExternalStore(subscribe, () => available, () => false);
}

export function requestJournalReopen() {
  opener?.();
}
