// Visite guidée « projecteur » (chantier CHANTIER_GUIDE_INTERACTIF) : types et
// étapes. Le moteur (components/tour/GuidedTour.tsx) ne connaît que ces types.
// Étapes 1-6 sur /play, 7-9 sur /play/results, 10 sur n'importe quelle page.

import { MARGIN_BONUS_DISPLAY_TIERS, MATCH_WINNER_POINTS } from "@/lib/scoring/engine";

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
  /** Texte pour un invité, à la place de `body`. */
  guestBody?: string;
  /** Étape masquée quand la condition est fausse. */
  when?: (context: TourContext) => boolean;
  /**
   * Cible absente : l'étape se joue sur une maquette rendue par le guide,
   * gestes jamais enregistrés. `match` = match générique pronostiquable
   * (DemoMatchCard, aucun match ouvert) ; `result` = rang Résultats d'exemple
   * (DemoResultRow, aucun match terminé).
   */
  demo?: "match" | "result";
  /** Texte en mode démo, à la place de `body`. */
  demoBody?: string;
  /** Cible absente : l'étape est sautée sans rien montrer (ex. bracket hors NBA Cup). */
  optional?: boolean;
};

/** Étape d'explication : on avance avec le bouton (« OK » par défaut). */
export type TourInfoStep = TourStepBase & {
  kind: "info";
  okLabel?: string;
};

/**
 * Étape geste : on avance quand le composant émet `advanceOn` (emitTourEvent),
 * ou quand le joueur arrive sur la page `advanceOnRoute` (onglet touché).
 */
export type TourActionStep = TourStepBase & {
  kind: "action";
  advanceOn?: TourEventName;
  advanceOnRoute?: string;
  /**
   * Le geste n'avance pas tout seul : il fait apparaître « Continuer », et le
   * joueur peut encore ajuster (écart : plusieurs appuis sur + / −, saisie).
   */
  confirmGesture?: boolean;
  /**
   * Consigne une fois le geste fait (ou l'étape revisitée avec « Retour ») :
   * « Continuer » est proposé. Défaut : DEFAULT_DONE_HINT.
   */
  doneHint?: string;
};

export const DEFAULT_DONE_HINT = "Touche « Continuer » pour passer à la suite.";

/**
 * Étape à deux choix (« Valider maintenant » / « Plus tard ») : le premier
 * envoie `requestEvent` à l'élément éclairé (qui ouvre sa propre confirmation),
 * on avance quand `advanceOn` arrive ; « Plus tard » avance directement.
 * En mode démo, simple étape « OK » (rien à valider).
 */
export type TourChoiceStep = TourStepBase & {
  kind: "choice";
  primaryLabel: string;
  guestPrimaryLabel?: string;
  laterLabel: string;
  requestEvent: TourEventName;
  advanceOn: TourEventName;
};

export type TourStep = TourInfoStep | TourActionStep | TourChoiceStep;

/** Événements entre les composants de l'appli et le guide. */
export const TOUR_EVENTS = {
  winnerPicked: "tour:winner-picked",
  marginPicked: "tour:margin-picked",
  /** Envoyé PAR le guide à l'élément éclairé : « ouvre ta confirmation de validation ». */
  validateRequest: "tour:validate-request",
  pronoValidated: "tour:prono-validated",
  /** Un invité a tenté de valider : le parcours d'inscription prend la main, guide terminé. */
  guestValidateAttempt: "tour:guest-validate-attempt",
} as const;

export type TourEventName = (typeof TOUR_EVENTS)[keyof typeof TOUR_EVENTS];

/** Valeurs `data-tour` posées dans l'appli (une seule source pour les composants et les étapes). */
export const TOUR_TARGETS = {
  matchCard: "match-card",
  matchWinner: "match-winner",
  matchMargin: "match-margin",
  matchBareme: "match-bareme",
  matchValidate: "match-validate",
  bracketEntry: "bracket-entry",
  tabResults: "tab-results",
  resultRow: "result-row",
  leagueScope: "league-scope",
  tabBar: "tab-bar",
} as const;

const maxMarginBonus = MARGIN_BONUS_DISPLAY_TIERS[0]?.points ?? 0;

/** Étapes de la visite (1-6 /play, 7-9 /play/results, 10 partout). */
export const PLAY_TOUR_STEPS: readonly TourStep[] = [
  {
    id: "match-card",
    route: "/play",
    target: TOUR_TARGETS.matchCard,
    kind: "info",
    title: "Chaque soir, tes pronos",
    body: "Pour chaque match NBA, tu choisis le vainqueur et l'écart de points. On te montre sur ce match.",
    demo: "match",
    demoBody:
      "Pour chaque match NBA, tu choisis le vainqueur et l'écart de points. Pas de match ouvert en ce moment : on s'entraîne sur un match d'exemple, rien n'est enregistré.",
  },
  {
    id: "match-winner",
    route: "/play",
    target: TOUR_TARGETS.matchWinner,
    kind: "action",
    advanceOn: TOUR_EVENTS.winnerPicked,
    title: "Qui gagne ?",
    body: "Touche l'équipe qui, selon toi, va gagner.",
    doneHint: "Tu peux changer d'équipe, puis « Continuer ».",
    demo: "match",
  },
  {
    id: "match-margin",
    route: "/play",
    target: TOUR_TARGETS.matchMargin,
    kind: "action",
    advanceOn: TOUR_EVENTS.marginPicked,
    confirmGesture: true,
    title: "De combien ?",
    body: "Choisis l'écart avec « + » et « − », ou touche la case pour taper un nombre.",
    doneHint: "Ajuste si tu veux, puis « Continuer ».",
    demo: "match",
  },
  {
    id: "match-bareme",
    route: "/play",
    target: TOUR_TARGETS.matchBareme,
    kind: "info",
    title: "Le barème",
    body: `Bon vainqueur : ${MATCH_WINNER_POINTS} pts. Plus l'écart est juste, plus tu gagnes de bonus (jusqu'à +${maxMarginBonus}). Ce bouton « ? » te le rappelle à tout moment.`,
  },
  {
    id: "match-validate",
    route: "/play",
    target: TOUR_TARGETS.matchValidate,
    kind: "choice",
    primaryLabel: "Valider maintenant",
    guestPrimaryLabel: "Valider (crée ton compte)",
    laterLabel: "Plus tard",
    requestEvent: TOUR_EVENTS.validateRequest,
    advanceOn: TOUR_EVENTS.pronoValidated,
    title: "Valider ou garder en brouillon",
    body: "Un prono validé n'est plus modifiable. Tu peux aussi l'enregistrer en brouillon et le valider plus tard, avant le coup d'envoi.",
    demo: "match",
    demoBody:
      "Sur un vrai match, tu valides ici ton prono (il n'est alors plus modifiable) ou tu le gardes en brouillon jusqu'au coup d'envoi.",
  },
  {
    id: "bracket-entry",
    route: "/play",
    target: TOUR_TARGETS.bracketEntry,
    kind: "info",
    title: "Le bracket NBA Cup",
    body: "Pronostique aussi tout le tableau de la NBA Cup, des quarts à la finale. C'est par ici.",
    optional: true,
  },
  {
    id: "tab-results",
    route: "/play",
    target: TOUR_TARGETS.tabResults,
    kind: "action",
    advanceOnRoute: "/play/results",
    title: "Tes résultats",
    body: "Une fois le match commencé, ton prono passe dans « Résultats ». Touche l'onglet.",
    doneHint: "Touche l'onglet ou « Continuer ».",
  },
  {
    id: "result-row",
    route: "/play/results",
    target: TOUR_TARGETS.resultRow,
    kind: "info",
    title: "Score, prono, points",
    body: "Pour chaque match terminé : le score final, ton prono et les points gagnés. Touche la carte pour plus de détails.",
    demo: "result",
    demoBody:
      "Pas encore de match terminé : voici un exemple. Tu y retrouves le score final, ton prono et les points gagnés.",
  },
  {
    id: "league-scope",
    route: "/play/results",
    target: TOUR_TARGETS.leagueScope,
    kind: "info",
    title: "Entre amis",
    body: "Filtre par ligue pour comparer tes pronos à ceux de tes amis.",
    optional: true,
  },
  {
    id: "tab-bar",
    route: "*",
    target: TOUR_TARGETS.tabBar,
    kind: "info",
    okLabel: "C'est parti",
    title: "Le reste de l'appli",
    body: "Actualité, classement, chat avec ta ligue et ton profil : tout est dans cette barre. Bon jeu !",
    guestBody:
      "Classement et chat sont ouverts à tous. Crée ton compte pour suivre l'actualité, rejoindre une ligue et garder tes pronos. Bon jeu !",
  },
];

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
