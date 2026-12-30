"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { FocusTrap } from "@/components/ui/FocusTrap";
import {
  BUBBLE_GAP,
  MIN_BUBBLE_HEIGHT,
  bubbleMaxHeight,
  clipSpot,
  isTallTarget,
  placeBubble,
  scrollDelta,
  spotlightBox,
  type Box,
  type Viewport,
} from "@/lib/tour/geometry";
import {
  advanceTourProgress,
  isTourDisabled,
  markTourBracketSeen,
  markTourShownThisVisit,
  parseTourProgress,
  previousTourIndex,
  readTourRaw,
  resolveTourStartIndex,
  subscribeTourStorage,
  writeTourProgress,
} from "@/lib/tour/state";
import {
  DEFAULT_DONE_HINT,
  TOUR_EVENTS,
  tourStepBody,
  tourStepMatchesRoute,
  tourTargetSelector,
  type TourStep,
} from "@/lib/tour/steps";
import { DemoLeagueRow } from "./DemoLeagueRow";
import { DemoMatchCard } from "./DemoMatchCard";
import { DemoResultRow } from "./DemoResultRow";
import { GuestWelcome } from "./GuestWelcome";
import { alignInScroller, MATCH_SCROLLER_SELECTOR } from "@/components/play/matchScroller";
import styles from "./GuidedTour.module.css";

// Visite guidée « projecteur » (chantier CHANTIER_GUIDE_INTERACTIF). Fond
// assombri percé autour de l'élément `data-tour` de l'étape, bulle au-dessus
// ou en dessous, clics bloqués hors de la découpe. Étape `info` : « Suivant » ;
// `action` : la découpe laisse passer le geste, on avance sur l'événement émis
// par le composant (emitTourEvent) ; `choice` : « Valider maintenant » /
// « Plus tard ».
//
// Avancement mémorisé sur l'appareil (lib/tour/state.ts) : rien n'est rendu
// côté serveur ni à l'hydratation, le guide apparaît au premier rendu client.
// Le guide se met en pause tant qu'un autre dialogue modal est ouvert (sa
// propre confirmation de validation, l'aide « ? », une autre popup) ou que le
// bandeau cookies est là : une fenêtre à la fois.

/** Délai d'attente d'une cible absente avant de montrer la bulle seule (jamais coincé). */
const TARGET_WAIT_MS = 4000;
/** Délai, une fois la page rendue, avant de conclure qu'une cible « démo » ou « facultative » n'y est pas. */
const MISSING_WAIT_MS = 1200;
/** Page sans repère `data-tour-page` (chargement très lent, erreur) : on conclut quand même. */
const PAGE_WAIT_MS = 10000;
/** Contrôles après le défilement : un changement de page peut l'interrompre et laisser la cible hors écran. */
const SCROLL_CHECKS_MS = [900, 2000, 3500];

const TOUR_UI_ATTRIBUTE = "data-tour-ui";
/** Étape bracket : vue en NBA Cup, la popup NBA Cup ne revient plus (NbaCupPopupWatcher). */
const BRACKET_STEP_ID = "bracket-entry";
const OTHER_DIALOG_SELECTOR = `[aria-modal="true"]:not([${TOUR_UI_ATTRIBUTE}]), [data-consent-banner]`;
const NO_DEMO: Record<DemoKind, boolean> = { match: false, result: false, league: false };

function subscribeDialogs(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal"] });
  return () => observer.disconnect();
}

/** La carte d'exemple, quand elle est affichée, l'emporte sur la page qu'elle couvre. */
function findTarget(target: string): HTMLElement | null {
  const selector = tourTargetSelector(target);
  return (
    document.querySelector<HTMLElement>(`[data-tour-demo] ${selector}`) ?? document.querySelector<HTMLElement>(selector)
  );
}

/** Bas de la zone libre : au-dessus du bandeau des scores et de la barre du
 *  bas (sauf quand la cible est dans cette barre). */
function readSafeBottom(element: HTMLElement | null): number {
  if (element?.closest('[data-tour="tab-bar"]')) return window.innerHeight;
  let bottom = window.innerHeight;
  for (const bar of document.querySelectorAll('[data-live-ticker], [data-tour="tab-bar"]')) {
    const box = bar.getBoundingClientRect();
    if (box.height > 0 && box.top > window.innerHeight / 2) bottom = Math.min(bottom, box.top);
  }
  return bottom;
}

function bubbleBox(): DOMRect | null {
  const box = document.querySelector(`[${TOUR_UI_ATTRIBUTE}][role="dialog"]`)?.getBoundingClientRect();
  return box && box.height > 0 ? box : null;
}

function scrollToTarget(element: HTMLElement, block: "start" | undefined, behavior: ScrollBehavior): void {
  // Carte rangée plus loin dans la ligne de sa nuit : on l'amène d'abord.
  alignInScroller(element, "auto");
  const box = element.getBoundingClientRect();
  // Maquette du guide et barre du bas : fixes, la page n'a pas à défiler.
  if (element.closest('[data-tour-demo], [data-tour="tab-bar"]')) {
    const resolved = block ?? (isTallTarget(box.height, window.innerHeight) ? "start" : "center");
    element.scrollIntoView({ block: resolved, behavior });
    return;
  }
  const delta = scrollDelta(box, {
    safeBottom: readSafeBottom(element),
    screenBottom: window.innerHeight,
    bubbleHeight: bubbleBox()?.height ?? MIN_BUBBLE_HEIGHT,
    alignStart: block === "start",
  });
  if (delta !== 0) window.scrollBy({ top: delta, behavior });
}

/** Cible qui dépasse de la zone libre, ou passe sous la bulle. */
function isHidden(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  const bubble = bubbleBox();
  return (
    box.top < 0 ||
    (element.closest(MATCH_SCROLLER_SELECTOR) !== null && (box.left < 0 || box.right > window.innerWidth)) ||
    box.bottom > readSafeBottom(element) ||
    (bubble !== null && box.top < bubble.bottom && box.bottom > bubble.top)
  );
}

function readViewport(): Viewport {
  const viewport: Viewport = { width: window.innerWidth, height: window.innerHeight };
  const visual = window.visualViewport;
  // Zoom à deux doigts : la zone visible ne dit plus rien du clavier.
  if (visual && Math.abs(visual.scale - 1) < 0.01) {
    viewport.visibleTop = visual.offsetTop;
    viewport.visibleHeight = visual.height;
  }
  return viewport;
}

function isOtherDialogOpen(): boolean {
  return document.querySelector(OTHER_DIALOG_SELECTOR) !== null;
}

type GuidedTourProps = {
  /** Étapes déjà filtrées pour ce joueur (visibleTourSteps). */
  steps: readonly TourStep[];
  isGuest: boolean;
  /** Points maximum d'un prono perso dans la compétition en cours. */
  maxBetPoints: number;
  /** NBA Cup : l'étape bracket vue dispense de la popup NBA Cup. */
  marksBracketSeen?: boolean;
  onEnd?: (outcome: "done" | "skipped") => void;
};

export function GuidedTour({ steps, isGuest, maxBetPoints, marksBracketSeen = false, onEnd }: GuidedTourProps) {
  const pathname = usePathname();
  const router = useRouter();
  // `undefined` = rendu serveur / hydratation : on ne sait pas encore, on ne montre rien.
  const raw = useSyncExternalStore(subscribeTourStorage, readTourRaw, () => undefined);
  const disabled = useSyncExternalStore(subscribeTourStorage, isTourDisabled, () => true);
  const paused = useSyncExternalStore(subscribeDialogs, isOtherDialogOpen, () => false);
  // Cible absente (aucun match ouvert / terminé) : les étapes `demo` de ce
  // type se jouent sur la maquette correspondante.
  const [demoKinds, setDemoKinds] = useState<Record<DemoKind, boolean>>(NO_DEMO);
  const stepIds = useMemo(() => steps.map((step) => step.id), [steps]);
  // Mémoire de la visite en cours (pas du stockage : sans gravité si perdue).
  // Étapes facultatives sautées faute de cible : sautées aussi en reculant.
  const [skippedIds, setSkippedIds] = useState<ReadonlySet<string>>(() => new Set());
  // Étape la plus loin atteinte : en dessous, une étape geste est déjà faite
  // et propose « Suivant » (le geste reste possible).
  const [furthestIndex, setFurthestIndex] = useState(0);
  // Dernier mouvement = « Précédent » : une étape facultative sans cible recule encore.
  const [goingBack, setGoingBack] = useState(false);
  // Choix faits sur le match d'exemple, gardés même quand la carte se démonte
  // (étapes 6 et plus, puis « Précédent »).
  const [demoPick, setDemoPick] = useState<DemoPick>({ winner: null, margin: null });
  // Page quittée par « Précédent » : l'étape « va sur cette page » (7) ne doit
  // pas se revalider tant qu'on n'en est pas sorti.
  const backFromPathRef = useRef<string | null>(null);

  const index =
    raw === undefined ? null : resolveTourStartIndex({ disabled, progress: parseTourProgress(raw), stepIds });

  // Fin de visite : relancé depuis le Profil, le guide repart de zéro.
  const resetVisit = useCallback(() => {
    setDemoKinds(NO_DEMO);
    setSkippedIds(new Set());
    setFurthestIndex(0);
    setGoingBack(false);
    setDemoPick({ winner: null, margin: null });
  }, []);

  const advance = useCallback(() => {
    if (index === null) return;
    const next = advanceTourProgress(index, stepIds);
    setGoingBack(false);
    setFurthestIndex((current) => Math.max(current, index + 1));
    writeTourProgress(next);
    if (next.status === "done") {
      resetVisit();
      onEnd?.("done");
      return;
    }
    // « Suivant » sur une étape dont la suite est sur une autre page : on y va.
    const nextStep = steps[index + 1];
    if (nextStep && !tourStepMatchesRoute(nextStep, pathname)) router.push(nextStep.route);
  }, [index, stepIds, steps, pathname, router, resetVisit, onEnd]);

  const back = useCallback(() => {
    if (index === null) return;
    const previous = previousTourIndex(index, stepIds, skippedIds);
    if (previous === null) return;
    setGoingBack(true);
    setFurthestIndex((current) => Math.max(current, index));
    writeTourProgress({ status: "in-progress", stepId: stepIds[previous] });
    const route = steps[previous].route;
    if (route !== "*" && route !== pathname) {
      backFromPathRef.current = pathname;
      router.push(route);
    }
  }, [index, stepIds, skippedIds, steps, pathname, router]);

  // Étape facultative sans cible : sautée dans le sens du mouvement.
  const skipOptional = useCallback(() => {
    if (index === null) return;
    if (goingBack) {
      back();
      return;
    }
    const id = stepIds[index];
    setSkippedIds((current) => new Set(current).add(id));
    advance();
  }, [index, stepIds, goingBack, back, advance]);

  const skip = useCallback(() => {
    writeTourProgress({ status: "skipped" });
    resetVisit();
    onEnd?.("skipped");
  }, [resetVisit, onEnd]);

  const enterMatchDemo = useCallback(() => setDemoKinds((current) => ({ ...current, match: true })), []);
  const enterResultDemo = useCallback(() => setDemoKinds((current) => ({ ...current, result: true })), []);
  const enterLeagueDemo = useCallback(() => setDemoKinds((current) => ({ ...current, league: true })), []);

  // Étape « touche l'onglet » : on avance dès que le joueur arrive sur la page
  // visée (lien touché dans la découpe, ou tout autre chemin).
  const currentStep = index === null ? undefined : steps[index];
  const routeToReach = currentStep?.kind === "action" ? currentStep.advanceOnRoute : undefined;
  useEffect(() => {
    if (backFromPathRef.current !== null && backFromPathRef.current !== pathname) backFromPathRef.current = null;
    if (routeToReach && pathname === routeToReach && backFromPathRef.current !== pathname) advance();
  }, [routeToReach, pathname, advance]);

  // Étape choix : écoutée ici et non dans la bulle, démontée pendant que la
  // confirmation est ouverte. Sinon « Prono validé » arrive sans personne pour
  // l'entendre et le guide reste bloqué.
  const choiceDoneEvent = currentStep?.kind === "choice" ? currentStep.advanceOn : undefined;
  useEffect(() => {
    if (!choiceDoneEvent) return;
    window.addEventListener(choiceDoneEvent, advance);
    return () => window.removeEventListener(choiceDoneEvent, advance);
  }, [choiceDoneEvent, advance]);

  // Invité qui valide un prono : l'inscription (PendingActionReplay) prend la
  // main, le guide est terminé et ne reprendra pas après.
  const active = index !== null;
  useEffect(() => {
    if (!isGuest || !active) return;
    function finish() {
      writeTourProgress({ status: "done" });
      onEnd?.("done");
    }
    window.addEventListener(TOUR_EVENTS.guestValidateAttempt, finish);
    return () => window.removeEventListener(TOUR_EVENTS.guestValidateAttempt, finish);
  }, [isGuest, active, onEnd]);

  const step = index === null ? undefined : steps[index];
  if (index === null || !step || !tourStepMatchesRoute(step, pathname)) return null;

  // Visiteur qui n'a encore rien commencé : l'accueil lui laisse le choix. Une
  // fois une étape mémorisée (« Découvrir le jeu », « Revoir le guide »), le
  // guide prend la suite.
  if (isGuest && parseTourProgress(raw ?? null).status === "new") {
    if (paused) return null;
    return createPortal(
      <div className={styles.root}>
        <GuestWelcome
          onDiscover={() => writeTourProgress({ status: "in-progress", stepId: stepIds[0] })}
          onSkip={skip}
        />
      </div>,
      document.body
    );
  }

  // Le match générique reste monté d'une étape démo à l'autre (et pendant les
  // étapes intermédiaires de la même page) pour garder le vainqueur choisi.
  const lastMatchDemoIndex = steps.findLastIndex((candidate) => candidate.demo === "match");
  const winnerStepIndex = steps.findIndex((candidate) => candidate.id === "match-winner");
  const canGoBack = previousTourIndex(index, stepIds, skippedIds) !== null;
  const showMatchDemo = demoKinds.match && index <= lastMatchDemoIndex;
  const showResultDemo = demoKinds.result && step.demo === "result";
  const showLeagueDemo = demoKinds.league && step.demo === "league";
  const stepDemo = step.demo !== undefined && demoKinds[step.demo];
  const enterDemo =
    step.demo === "match"
      ? enterMatchDemo
      : step.demo === "result"
        ? enterResultDemo
        : step.demo === "league"
          ? enterLeagueDemo
          : undefined;

  return createPortal(
    <div className={styles.root}>
      {showMatchDemo ? (
        <DemoMatchCard
          revealPicked={winnerStepIndex !== -1 && index > winnerStepIndex}
          hidden={paused}
          pick={demoPick}
          onPick={setDemoPick}
          maxBetPoints={maxBetPoints}
        />
      ) : null}
      {showResultDemo ? <DemoResultRow hidden={paused} /> : null}
      {showLeagueDemo ? <DemoLeagueRow hidden={paused} /> : null}
      {paused ? null : (
        <TourStepView
          key={step.id}
          step={step}
          position={index + 1}
          total={steps.length}
          demo={stepDemo}
          isGuest={isGuest}
          maxBetPoints={maxBetPoints}
          marksBracketSeen={marksBracketSeen}
          revisit={index < furthestIndex}
          onAdvance={advance}
          onBack={canGoBack ? back : undefined}
          onSkip={skip}
          onMissing={enterDemo && !stepDemo ? enterDemo : step.optional ? skipOptional : undefined}
        />
      )}
    </div>,
    document.body
  );
}

type DemoKind = NonNullable<TourStep["demo"]>;

export type DemoPick = { winner: string | null; margin: number | null };

/** `busy` : la page a des matchs à venir (on ne dit pas « pas de match »). */
type Layout = { rect: Box | null; viewport: Viewport; busy: boolean; safeBottom: number; bubbleTop: number | null };

function sameLayout(a: Layout, b: Layout): boolean {
  const r1 = a.rect;
  const r2 = b.rect;
  const sameRect =
    r1 === r2 ||
    (r1 !== null &&
      r2 !== null &&
      r1.top === r2.top &&
      r1.left === r2.left &&
      r1.width === r2.width &&
      r1.height === r2.height);
  return (
    sameRect &&
    a.busy === b.busy &&
    a.safeBottom === b.safeBottom &&
    a.bubbleTop === b.bubbleTop &&
    a.viewport.width === b.viewport.width &&
    a.viewport.height === b.viewport.height &&
    a.viewport.visibleTop === b.viewport.visibleTop &&
    a.viewport.visibleHeight === b.viewport.visibleHeight
  );
}

/** Position de la cible, suivie au scroll, au redimensionnement et aux changements du DOM. */
function useTargetLayout(
  step: TourStep,
  onMissing: (() => void) | undefined
): { layout: Layout | null; timedOut: boolean } {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const { target, route, scrollBlock } = step;

  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pageSelector = route === "*" ? null : `[data-tour-page="${route}"]`;
    let frame = 0;
    let scrolled = false;
    let found = false;
    let armed = false;
    let missingTimer = 0;
    let timeoutTimer = 0;
    // Ligne de matchs figée pendant l'étape : un glissement du doigt sortirait la
    // cible de l'écran, avec tout le reste bloqué. Règle dans <head> et non style
    // posé sur la ligne : React ne l'a pas forcément encore hydratée.
    let rowLock: HTMLStyleElement | null = null;

    // Les délais « cible absente » ne courent qu'une fois la page rendue : sur
    // un réseau lent, on ne conclut pas « pas de match » pendant le chargement.
    function arm() {
      if (armed) return;
      armed = true;
      window.clearTimeout(pageTimer);
      if (onMissing) {
        missingTimer = window.setTimeout(() => {
          if (!found) onMissing();
        }, MISSING_WAIT_MS);
      }
      timeoutTimer = window.setTimeout(() => {
        if (!found) setTimedOut(true);
      }, TARGET_WAIT_MS);
    }

    // Rattrapage sans animation, en nombre limité : on ne lutte pas contre le
    // joueur qui défile. Compté depuis l'apparition de la cible : une page lente
    // à charger arrive bien après le montage de l'étape.
    let scrollChecks: number[] = [];
    function watchScroll() {
      scrollChecks = SCROLL_CHECKS_MS.map((delay) =>
        window.setTimeout(() => {
          const element = findTarget(target);
          if (!element) return;
          // Cachée par un bord, le bandeau, la barre ou la bulle (défilement
          // arrêté en route, hauteur de bulle pas encore connue au premier).
          if (isHidden(element)) scrollToTarget(element, scrollBlock, "auto");
        }, delay)
      );
    }

    function measure() {
      frame = 0;
      const page = pageSelector ? document.querySelector(pageSelector) : null;
      const element = findTarget(target);
      // Cible disparue après coup (carte rafraîchie) : les délais repartent,
      // sinon le guide attendrait sans fin.
      if (!element && found) {
        found = false;
        armed = false;
        window.clearTimeout(missingTimer);
        window.clearTimeout(timeoutTimer);
      }
      if (page || !pageSelector) arm();
      if (element && !scrolled) {
        scrolled = true;
        // Carte rangée dans une section repliée (« plus tard ») : on l'ouvre.
        element.closest("details:not([open])")?.setAttribute("open", "");
        scrollToTarget(element, scrollBlock, reduceMotion ? "auto" : "smooth");
        if (element.closest(MATCH_SCROLLER_SELECTOR) && !rowLock) {
          rowLock = document.createElement("style");
          rowLock.textContent = `${MATCH_SCROLLER_SELECTOR}{overflow-x:hidden!important}`;
          document.head.append(rowLock);
        }
        watchScroll();
      }
      if (element) found = true;
      const box = element?.getBoundingClientRect();
      const next: Layout = {
        rect: box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null,
        viewport: readViewport(),
        busy: Number(page?.getAttribute("data-tour-matches") ?? 0) > 0,
        safeBottom: element?.closest("[data-tour-demo]") ? window.innerHeight : readSafeBottom(element),
        bubbleTop: bubbleBox()?.top ?? null,
      };
      setLayout((previous) => (previous && sameLayout(previous, next) ? previous : next));
    }

    function schedule() {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    }

    const pageTimer = window.setTimeout(arm, PAGE_WAIT_MS);
    schedule();
    // Cible rendue plus tard (chargement) ou déplacée par un contenu inséré au-dessus.
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    // Image ou police chargée après coup : la page bouge sans changement du DOM,
    // et une découpe restée à l'ancienne place bloquerait le geste.
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resizeObserver?.observe(document.body);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    // iOS : barre d'adresse et clavier changent la zone visible sans « resize » fiable.
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);

    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      rowLock?.remove();
      scrollChecks.forEach((id) => window.clearTimeout(id));
      window.clearTimeout(pageTimer);
      window.clearTimeout(missingTimer);
      window.clearTimeout(timeoutTimer);
      observer.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [target, route, scrollBlock, onMissing]);

  return { layout, timedOut };
}

type TourStepViewProps = {
  step: TourStep;
  position: number;
  total: number;
  /** Étape jouée sur le match générique. */
  demo: boolean;
  isGuest: boolean;
  maxBetPoints: number;
  marksBracketSeen: boolean;
  /** Étape déjà passée (on y est revenu par « Précédent ») : geste déjà fait. */
  revisit: boolean;
  onAdvance: () => void;
  /** Absent sur la première étape. */
  onBack: (() => void) | undefined;
  onSkip: () => void;
  /** Cible absente après un court délai : bascule démo ou étape sautée. */
  onMissing: (() => void) | undefined;
};

function TourStepView({
  step,
  position,
  total,
  demo,
  isGuest,
  maxBetPoints,
  marksBracketSeen,
  revisit,
  onAdvance,
  onBack,
  onSkip,
  onMissing,
}: TourStepViewProps) {
  const { layout, timedOut } = useTargetLayout(step, onMissing);
  const rect = layout?.rect ?? null;
  // Geste fait sur une étape `confirmGesture` : « Suivant » apparaît.
  const [gestureMade, setGestureMade] = useState(false);

  // Étape geste : le composant signale que c'est fait (choix : voir GuidedTour).
  const advanceOn = step.kind === "action" ? (step.advanceOn ?? null) : null;
  const confirmGesture = step.kind === "action" && step.confirmGesture === true;
  useEffect(() => {
    if (!advanceOn) return;
    const onEvent = confirmGesture ? () => setGestureMade(true) : onAdvance;
    window.addEventListener(advanceOn, onEvent);
    return () => window.removeEventListener(advanceOn, onEvent);
  }, [advanceOn, confirmGesture, onAdvance]);

  // Bracket NBA Cup montré par le guide : plus besoin de la popup NBA Cup.
  const targetShown = rect !== null;
  useEffect(() => {
    if (marksBracketSeen && step.id === BRACKET_STEP_ID && targetShown) markTourBracketSeen();
  }, [marksBracketSeen, step.id, targetShown]);

  // Bulle à l'écran : les annonces attendront la visite suivante.
  const shown = layout !== null && (rect !== null || timedOut);
  useEffect(() => {
    if (shown) markTourShownThisVisit();
  }, [shown]);

  // Cible pas encore là : on attend sans rien bloquer, puis bulle seule (jamais coincé).
  if (!layout || (!rect && !timedOut)) return null;

  const titleId = `tour-title-${step.id}`;
  const bodyId = `tour-body-${step.id}`;
  const spot = rect ? clipSpot(spotlightBox(rect, layout.viewport), layout.safeBottom) : null;
  // Cible trop haute pour la bulle : la découpe s'arrête avant elle. La place de
  // la bulle se calcule sur la découpe entière, sinon les deux se poursuivraient.
  const drawn = spot && layout.bubbleTop !== null ? clipSpot(spot, layout.bubbleTop - BUBBLE_GAP) : spot;
  // Sans cible, une étape geste ne peut pas se faire : elle devient une étape « OK ».
  const waitsForGesture = step.kind === "action" && spot !== null;
  // Geste déjà fait (ou revisité) : on peut continuer, ou le refaire / l'ajuster.
  const canContinue = !waitsForGesture || gestureMade || revisit;
  // Choix réel seulement sur un vrai match éclairé ; en démo il n'y a rien à valider.
  const offersChoice = step.kind === "choice" && spot !== null && !demo;
  const okLabel = step.kind === "info" ? (step.okLabel ?? "Suivant") : "Suivant";
  const body = tourStepBody(step, { demo, busy: layout.busy, isGuest, maxBetPoints });

  function requestFromTarget() {
    if (step.kind !== "choice") return;
    document.querySelector(tourTargetSelector(step.target))?.dispatchEvent(new Event(step.requestEvent));
  }

  let bubbleStyle: CSSProperties | undefined;
  if (spot) {
    const placement = placeBubble(spot, layout.viewport);
    bubbleStyle =
      placement.side === "below"
        ? { top: placement.top, maxHeight: bubbleMaxHeight(placement, layout.viewport) }
        : { bottom: placement.bottom, maxHeight: bubbleMaxHeight(placement, layout.viewport) };
  }

  const tourUi = { [TOUR_UI_ATTRIBUTE]: "" };

  return (
    <>
      {drawn ? (
        <div
          className={styles.spotlight}
          style={{ top: drawn.top, left: drawn.left, width: drawn.width, height: drawn.height }}
          aria-hidden="true"
        />
      ) : (
        <div className={styles.dim} aria-hidden="true" />
      )}

      {/* Clics bloqués hors cible. Étape geste ou choix : quatre panneaux
          autour de la découpe, le trou laisse passer le doigt. Sinon : tout l'écran. */}
      {(waitsForGesture || offersChoice) && drawn ? (
        <>
          <div className={styles.blocker} style={{ top: 0, left: 0, right: 0, height: drawn.top }} />
          <div className={styles.blocker} style={{ top: drawn.top + drawn.height, left: 0, right: 0, bottom: 0 }} />
          <div className={styles.blocker} style={{ top: drawn.top, left: 0, width: drawn.left, height: drawn.height }} />
          <div
            className={styles.blocker}
            style={{ top: drawn.top, left: drawn.left + drawn.width, right: 0, height: drawn.height }}
          />
        </>
      ) : (
        <div className={styles.blocker} style={{ inset: 0 }} />
      )}

      <FocusTrap
        onClose={onSkip}
        className={`${styles.bubble} ${spot ? "" : styles.bubbleCentered}`}
        style={bubbleStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        {...tourUi}
      >
        <p className={styles.progress} aria-label={`Étape ${position} sur ${total}`}>
          {position}/{total}
        </p>
        <h2 id={titleId} className={styles.title}>
          {step.title}
        </h2>
        <p id={bodyId} className={styles.body}>
          {body}
        </p>
        {step.table ? (
          <dl className={styles.table}>
            {step.table.map((row) => (
              <div key={row.label} className={styles.tableRow}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {waitsForGesture ? (
          <p className={styles.hint}>
            {canContinue
              ? ((step.kind === "action" ? step.doneHint : undefined) ?? DEFAULT_DONE_HINT)
              : "À toi de jouer : fais-le sur l'élément éclairé."}
          </p>
        ) : null}
        {/* Ordre DOM : action principale d'abord (FocusTrap y met le focus),
            « Passer » affiché en dessous / à gauche par le CSS. */}
        {offersChoice && step.kind === "choice" ? (
          <div className={styles.choices}>
            <button type="button" className={styles.primary} onClick={requestFromTarget}>
              {isGuest ? (step.guestPrimaryLabel ?? step.primaryLabel) : step.primaryLabel}
            </button>
            <button type="button" className={styles.secondary} onClick={onAdvance}>
              {step.laterLabel}
            </button>
            <TourLinks onBack={onBack} onSkip={onSkip} />
          </div>
        ) : (
          <div className={styles.actions}>
            {canContinue ? (
              <button type="button" className={styles.primary} onClick={onAdvance}>
                {okLabel}
              </button>
            ) : null}
            <TourLinks onBack={onBack} onSkip={onSkip} />
          </div>
        )}
      </FocusTrap>
    </>
  );
}

/** Liens discrets sous la bulle : « Précédent » (sauf étape 1) et « Passer ». */
function TourLinks({ onBack, onSkip }: { onBack: (() => void) | undefined; onSkip: () => void }) {
  return (
    <div className={styles.links}>
      {onBack ? (
        <button type="button" className={styles.skip} onClick={onBack}>
          Précédent
        </button>
      ) : null}
      <button type="button" className={styles.skip} onClick={onSkip}>
        Passer
      </button>
    </div>
  );
}
