// Avancement de la visite guidée, côté appareil uniquement (localStorage, pas
// de migration : même règle que les pastilles « vu »). Une seule clé versionnée :
// passer à `v2` refait voir le guide à tout le monde si son contenu change.
//
// Valeurs stockées : "done" | "skipped" | "step:<id>" (étape en cours). On
// mémorise l'id plutôt que le numéro : les étapes conditionnelles (NBA Cup,
// ligues) décalent les numéros d'un joueur à l'autre et d'un jour à l'autre.

import { PLAY_TOUR_STEPS } from "./steps";

export const TOUR_STORAGE_KEY = "tour:play:v1";

/** Coupe-circuit e2e (e2e/fixtures.ts), comme les autres popups. */
export const TOUR_DISABLED_KEY = "tour:disabled";

const STEP_PREFIX = "step:";

export type TourProgress =
  | { status: "new" }
  | { status: "done" }
  | { status: "skipped" }
  | { status: "in-progress"; stepId: string };

export function parseTourProgress(raw: string | null): TourProgress {
  if (raw === "done") return { status: "done" };
  if (raw === "skipped") return { status: "skipped" };
  if (raw?.startsWith(STEP_PREFIX) && raw.length > STEP_PREFIX.length) {
    return { status: "in-progress", stepId: raw.slice(STEP_PREFIX.length) };
  }
  // Absent ou illisible (ancienne forme, saisie à la main) : comme neuf.
  return { status: "new" };
}

export function serializeTourProgress(progress: TourProgress): string | null {
  switch (progress.status) {
    case "new":
      return null;
    case "done":
    case "skipped":
      return progress.status;
    case "in-progress":
      return `${STEP_PREFIX}${progress.stepId}`;
  }
}

/**
 * Index de l'étape à afficher, ou `null` si le guide ne doit pas s'afficher.
 * Étape mémorisée disparue (contenu changé, condition devenue fausse) : on
 * reprend au début plutôt que de sauter des explications.
 */
export function resolveTourStartIndex(input: {
  disabled: boolean;
  progress: TourProgress;
  stepIds: readonly string[];
}): number | null {
  const { disabled, progress, stepIds } = input;
  if (disabled || stepIds.length === 0) return null;
  if (progress.status === "done" || progress.status === "skipped") return null;
  if (progress.status === "in-progress") {
    const index = stepIds.indexOf(progress.stepId);
    return index === -1 ? 0 : index;
  }
  return 0;
}

/** Avancement après l'étape `index` : étape suivante, ou terminé après la dernière. */
export function advanceTourProgress(index: number, stepIds: readonly string[]): TourProgress {
  const next = stepIds[index + 1];
  return next === undefined ? { status: "done" } : { status: "in-progress", stepId: next };
}

/**
 * Bouton « Précédent » : étape précédente, en sautant celles passées faute de
 * cible (bracket sans point d'entrée). `null` s'il n'y en a pas.
 */
export function previousTourIndex(
  index: number,
  stepIds: readonly string[],
  skippedIds: ReadonlySet<string>
): number | null {
  for (let candidate = Math.min(index, stepIds.length) - 1; candidate >= 0; candidate -= 1) {
    if (!skippedIds.has(stepIds[candidate])) return candidate;
  }
  return null;
}

// --- Accès au stockage (navigateur) -----------------------------------------

const listeners = new Set<() => void>();

export function subscribeTourStorage(onChange: () => void): () => void {
  listeners.add(onChange);
  // Autre onglet qui avance ou passe le guide : on suit.
  function onStorage(event: StorageEvent) {
    if (event.key === null || event.key === TOUR_STORAGE_KEY || event.key === TOUR_DISABLED_KEY) onChange();
  }
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function readItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Valeur brute stockée (chaîne stable, utilisable comme instantané useSyncExternalStore). */
export function readTourRaw(): string | null {
  return readItem(TOUR_STORAGE_KEY);
}

export function isTourDisabled(): boolean {
  return readItem(TOUR_DISABLED_KEY) === "1";
}

export function writeTourProgress(progress: TourProgress): void {
  const value = serializeTourProgress(progress);
  try {
    if (value === null) window.localStorage.removeItem(TOUR_STORAGE_KEY);
    else window.localStorage.setItem(TOUR_STORAGE_KEY, value);
  } catch {
    // Stockage indisponible (navigation privée stricte) : le guide reviendra, sans gravité.
  }
  for (const listener of listeners) listener();
}

/**
 * Relancer le guide (bouton « Revoir le guide », lot 4), à sa première étape :
 * « new » rouvrirait d'abord l'accueil à un visiteur sans compte.
 */
export function resetTourProgress(): void {
  writeTourProgress({ status: "in-progress", stepId: PLAY_TOUR_STEPS[0].id });
}

/**
 * Guide encore à faire (ni terminé, ni passé, ni coupé) : les popups
 * (guide d'arrivée, NBA Cup, hebdo, récap, badges) attendent qu'il soit fini.
 */
export function isTourPendingFrom(raw: string | null, disabled: boolean): boolean {
  if (disabled) return false;
  const progress = parseTourProgress(raw);
  return progress.status !== "done" && progress.status !== "skipped";
}

export function isTourPending(): boolean {
  return isTourPendingFrom(readTourRaw(), isTourDisabled());
}

/**
 * Guide montré pendant cette visite (onglet du navigateur) : les annonces
 * attendent la visite suivante, même après « C'est parti » ou « Passer ».
 */
export const TOUR_SHOWN_SESSION_KEY = "tour:shown-this-visit";

export function markTourShownThisVisit(): void {
  try {
    if (window.sessionStorage.getItem(TOUR_SHOWN_SESSION_KEY) === "1") return;
    window.sessionStorage.setItem(TOUR_SHOWN_SESSION_KEY, "1");
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}

function isTourShownThisVisit(): boolean {
  try {
    return window.sessionStorage.getItem(TOUR_SHOWN_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

/** Les popups d'annonce attendent : guide à faire, ou montré pendant cette visite. */
export function isTourHoldingPopups(): boolean {
  if (isTourDisabled()) return false;
  return isTourPending() || isTourShownThisVisit();
}

/**
 * Étape bracket vue en NBA Cup (jamais en playoffs : la popup de la NBA Cup
 * suivante doit rester) : la popup NBA Cup ne s'affiche plus, le
 * guide a déjà montré le bracket. Clé à part, gardée quand on revoit le guide.
 */
export const TOUR_BRACKET_SEEN_KEY = "tour:seen:bracket-entry";

export function markTourBracketSeen(): void {
  try {
    window.localStorage.setItem(TOUR_BRACKET_SEEN_KEY, "1");
  } catch {
    // Sans stockage : la popup NBA Cup reviendra, sans gravité.
  }
}

export function isTourBracketSeen(): boolean {
  return readItem(TOUR_BRACKET_SEEN_KEY) === "1";
}
