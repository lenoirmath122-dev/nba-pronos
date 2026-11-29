// Visite guidée « projecteur » (chantier CHANTIER_GUIDE_INTERACTIF) : types et
// structure des étapes. Le moteur (components/tour/GuidedTour.tsx) ne connaît
// que ces types ; les étapes réelles de /play et /play/results arrivent aux
// lots 2 et 3.

/** Ce que le guide sait du joueur pour décider d'afficher une étape. */
export type TourContext = {
  isGuest: boolean;
  hasLeagues: boolean;
  nbaCupActive: boolean;
};

type TourStepBase = {
  /** Identifiant stable : c'est lui qui est mémorisé pour reprendre (pas l'index). */
  id: string;
  /** Page où l'étape se joue (`usePathname`), ou `"*"` pour n'importe laquelle. */
  route: string;
  /** Valeur de l'attribut `data-tour` de l'élément éclairé. */
  target: string;
  title: string;
  body: string;
  /** Étape masquée quand la condition est fausse (ex. hors période NBA Cup). */
  when?: (context: TourContext) => boolean;
};

/** Étape d'explication : on avance avec le bouton (« OK » par défaut). */
export type TourInfoStep = TourStepBase & {
  kind: "info";
  okLabel?: string;
};

/** Étape geste : on avance quand le composant émet `advanceOn` (emitTourEvent). */
export type TourActionStep = TourStepBase & {
  kind: "action";
  advanceOn: TourEventName;
};

export type TourStep = TourInfoStep | TourActionStep;

/** Événements émis par les composants pour faire avancer une étape action. */
export const TOUR_EVENTS = {
  winnerPicked: "tour:winner-picked",
  marginPicked: "tour:margin-picked",
} as const;

export type TourEventName = (typeof TOUR_EVENTS)[keyof typeof TOUR_EVENTS];

/** Étapes de la visite de /play. Vide au lot 1 (moteur seul) ; remplies aux lots 2-3. */
export const PLAY_TOUR_STEPS: readonly TourStep[] = [];

export function tourTargetSelector(target: string): string {
  return `[data-tour="${target}"]`;
}

/** Étapes à jouer pour ce joueur, dans l'ordre. */
export function visibleTourSteps(steps: readonly TourStep[], context: TourContext): TourStep[] {
  return steps.filter((step) => !step.when || step.when(context));
}

export function tourStepMatchesRoute(step: TourStep, pathname: string | null): boolean {
  return step.route === "*" || step.route === pathname;
}

/** À appeler par un composant quand le geste attendu est fait. Sans effet hors navigateur. */
export function emitTourEvent(name: TourEventName): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(name));
}
