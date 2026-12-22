"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { bubbleMaxHeight, isOffScreen, isTallTarget, placeBubble, spotlightBox, type Box, type Viewport } from "@/lib/tour/geometry";
import {
  advanceTourProgress,
  isTourDisabled,
  markTourBracketSeen,
  parseTourProgress,
  previousTourIndex,
  readTourRaw,
  resolveTourStartIndex,
  subscribeTourStorage,
  writeTourProgress,
} from "@/lib/tour/state";
import { DEFAULT_DONE_HINT, TOUR_EVENTS, tourStepMatchesRoute, tourTargetSelector, type TourStep } from "@/lib/tour/steps";
import { DemoMatchCard } from "./DemoMatchCard";
import { DemoResultRow } from "./DemoResultRow";
import styles from "./GuidedTour.module.css";

// Visite guidée « projecteur » (chantier CHANTIER_GUIDE_INTERACTIF). Fond
// assombri percé autour de l'élément `data-tour` de l'étape, bulle au-dessus
// ou en dessous, clics bloqués hors de la découpe. Étape `info` : « OK » ;
// `action` : la découpe laisse passer le geste, on avance sur l'événement émis
// par le composant (emitTourEvent) ; `choice` : « Valider maintenant » /
// « Plus tard ».
//
// Avancement mémorisé sur l'appareil (lib/tour/state.ts) : rien n'est rendu
// côté serveur ni à l'hydratation, le guide apparaît au premier rendu client.
// Le guide se met en pause tant qu'un autre dialogue modal est ouvert (sa
// propre confirmation de validation, l'aide « ? », une autre popup) ;
// l'ordre fin avec les popups de la coquille vient au lot 4.

/** Délai d'attente d'une cible absente avant de montrer la bulle seule (jamais coincé). */
const TARGET_WAIT_MS = 4000;
/** Délai avant de conclure qu'une cible « démo » ou « facultative » n'est pas sur la page. */
const MISSING_WAIT_MS = 1200;
/** Contrôles après le défilement : un changement de page peut l'interrompre et laisser la cible hors écran. */
const SCROLL_CHECKS_MS = [900, 2000, 3500];

const TOUR_UI_ATTRIBUTE = "data-tour-ui";
/** Étape 6 : une fois vue, la popup NBA Cup ne revient plus (NbaCupPopupWatcher). */
const BRACKET_STEP_ID = "bracket-entry";
const OTHER_DIALOG_SELECTOR = `[aria-modal="true"]:not([${TOUR_UI_ATTRIBUTE}])`;

function subscribeDialogs(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal"] });
  return () => observer.disconnect();
}

function isOtherDialogOpen(): boolean {
  return document.querySelector(OTHER_DIALOG_SELECTOR) !== null;
}

type GuidedTourProps = {
  /** Étapes déjà filtrées pour ce joueur (visibleTourSteps). */
  steps: readonly TourStep[];
  isGuest: boolean;
  onEnd?: (outcome: "done" | "skipped") => void;
};

export function GuidedTour({ steps, isGuest, onEnd }: GuidedTourProps) {
  const pathname = usePathname();
  const router = useRouter();
  // `undefined` = rendu serveur / hydratation : on ne sait pas encore, on ne montre rien.
  const raw = useSyncExternalStore(subscribeTourStorage, readTourRaw, () => undefined);
  const disabled = useSyncExternalStore(subscribeTourStorage, isTourDisabled, () => true);
  const paused = useSyncExternalStore(subscribeDialogs, isOtherDialogOpen, () => false);
  // Cible absente (aucun match ouvert / terminé) : les étapes `demo` de ce
  // type se jouent sur la maquette correspondante.
  const [demoKinds, setDemoKinds] = useState<Record<DemoKind, boolean>>({ match: false, result: false });
  const stepIds = useMemo(() => steps.map((step) => step.id), [steps]);
  // Mémoire de la visite en cours (pas du stockage : sans gravité si perdue).
  // Étapes facultatives sautées faute de cible : sautées aussi en reculant.
  const [skippedIds, setSkippedIds] = useState<ReadonlySet<string>>(() => new Set());
  // Étape la plus loin atteinte : en dessous, une étape geste est déjà faite
  // et propose « Continuer » (le geste reste possible).
  const [furthestIndex, setFurthestIndex] = useState(0);
  // Dernier mouvement = « Retour » : une étape facultative sans cible recule encore.
  const [goingBack, setGoingBack] = useState(false);
  // Choix faits sur le match d'exemple, gardés même quand la carte se démonte
  // (étapes 6 et plus, puis « Retour »).
  const [demoPick, setDemoPick] = useState<DemoPick>({ winner: null, margin: null });
  // Page quittée par « Retour » : l'étape « va sur cette page » (7) ne doit
  // pas se revalider tant qu'on n'en est pas sorti.
  const backFromPathRef = useRef<string | null>(null);

  const index =
    raw === undefined ? null : resolveTourStartIndex({ disabled, progress: parseTourProgress(raw), stepIds });

  const advance = useCallback(() => {
    if (index === null) return;
    const next = advanceTourProgress(index, stepIds);
    setGoingBack(false);
    setFurthestIndex((current) => Math.max(current, index + 1));
    writeTourProgress(next);
    if (next.status === "done") onEnd?.("done");
  }, [index, stepIds, onEnd]);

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
    onEnd?.("skipped");
  }, [onEnd]);

  const enterMatchDemo = useCallback(() => setDemoKinds((current) => ({ ...current, match: true })), []);
  const enterResultDemo = useCallback(() => setDemoKinds((current) => ({ ...current, result: true })), []);

  // Étape « touche l'onglet » : on avance dès que le joueur arrive sur la page
  // visée (lien touché dans la découpe, ou tout autre chemin).
  const currentStep = index === null ? undefined : steps[index];
  const routeToReach = currentStep?.kind === "action" ? currentStep.advanceOnRoute : undefined;
  useEffect(() => {
    if (backFromPathRef.current !== null && backFromPathRef.current !== pathname) backFromPathRef.current = null;
    if (routeToReach && pathname === routeToReach && backFromPathRef.current !== pathname) advance();
  }, [routeToReach, pathname, advance]);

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

  // Le match générique reste monté d'une étape démo à l'autre (et pendant les
  // étapes intermédiaires de la même page) pour garder le vainqueur choisi.
  const lastMatchDemoIndex = steps.findLastIndex((candidate) => candidate.demo === "match");
  const winnerStepIndex = steps.findIndex((candidate) => candidate.id === "match-winner");
  const canGoBack = previousTourIndex(index, stepIds, skippedIds) !== null;
  const showMatchDemo = demoKinds.match && index <= lastMatchDemoIndex;
  const showResultDemo = demoKinds.result && step.demo === "result";
  const stepDemo = step.demo !== undefined && demoKinds[step.demo];
  const enterDemo = step.demo === "match" ? enterMatchDemo : step.demo === "result" ? enterResultDemo : undefined;

  return createPortal(
    <div className={styles.root}>
      {showMatchDemo ? (
        <DemoMatchCard
          revealPicked={winnerStepIndex !== -1 && index > winnerStepIndex}
          hidden={paused}
          pick={demoPick}
          onPick={setDemoPick}
        />
      ) : null}
      {showResultDemo ? <DemoResultRow hidden={paused} /> : null}
      {paused ? null : (
        <TourStepView
          key={step.id}
          step={step}
          position={index + 1}
          total={steps.length}
          demo={stepDemo}
          isGuest={isGuest}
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

type Layout = { rect: Box | null; viewport: Viewport };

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
  return sameRect && a.viewport.width === b.viewport.width && a.viewport.height === b.viewport.height;
}

/** Position de la cible, suivie au scroll, au redimensionnement et aux changements du DOM. */
function useTargetLayout(
  target: string,
  onMissing: (() => void) | undefined
): { layout: Layout | null; timedOut: boolean } {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const selector = tourTargetSelector(target);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let scrolled = false;
    let found = false;

    function measure() {
      frame = 0;
      const element = document.querySelector<HTMLElement>(selector);
      if (element && !scrolled) {
        scrolled = true;
        const tall = isTallTarget(element.getBoundingClientRect().height, window.innerHeight);
        element.scrollIntoView({ block: tall ? "start" : "center", behavior: reduceMotion ? "auto" : "smooth" });
      }
      if (element) found = true;
      const box = element?.getBoundingClientRect();
      const next: Layout = {
        rect: box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
      setLayout((previous) => (previous && sameLayout(previous, next) ? previous : next));
    }

    function schedule() {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    }

    // Rattrapage sans animation, en nombre limité : on ne lutte pas contre le joueur qui défile.
    const scrollChecks = SCROLL_CHECKS_MS.map((delay) =>
      window.setTimeout(() => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element || !isOffScreen(element.getBoundingClientRect(), window.innerHeight)) return;
        const tall = isTallTarget(element.getBoundingClientRect().height, window.innerHeight);
        element.scrollIntoView({ block: tall ? "start" : "center", behavior: "auto" });
      }, delay)
    );

    schedule();
    const missingTimer = onMissing
      ? window.setTimeout(() => {
          if (!found) onMissing();
        }, MISSING_WAIT_MS)
      : 0;
    const timer = window.setTimeout(() => {
      if (!found) setTimedOut(true);
    }, TARGET_WAIT_MS);
    // Cible rendue plus tard (chargement) ou déplacée par un contenu inséré au-dessus.
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    // iOS : barre d'adresse et clavier changent la zone visible sans « resize » fiable.
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);

    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      scrollChecks.forEach((id) => window.clearTimeout(id));
      window.clearTimeout(missingTimer);
      window.clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [target, onMissing]);

  return { layout, timedOut };
}

type TourStepViewProps = {
  step: TourStep;
  position: number;
  total: number;
  /** Étape jouée sur le match générique. */
  demo: boolean;
  isGuest: boolean;
  /** Étape déjà passée (on y est revenu par « Retour ») : geste déjà fait. */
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
  revisit,
  onAdvance,
  onBack,
  onSkip,
  onMissing,
}: TourStepViewProps) {
  const { layout, timedOut } = useTargetLayout(step.target, onMissing);
  const rect = layout?.rect ?? null;
  // Geste fait sur une étape `confirmGesture` : « Continuer » apparaît.
  const [gestureMade, setGestureMade] = useState(false);

  // Étape geste ou choix : le composant signale que c'est fait.
  const advanceOn = step.kind === "info" ? null : (step.advanceOn ?? null);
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
    if (step.id === BRACKET_STEP_ID && targetShown) markTourBracketSeen();
  }, [step.id, targetShown]);

  // Cible pas encore là : on attend sans rien bloquer, puis bulle seule (jamais coincé).
  if (!layout || (!rect && !timedOut)) return null;

  const titleId = `tour-title-${step.id}`;
  const bodyId = `tour-body-${step.id}`;
  const spot = rect ? spotlightBox(rect, layout.viewport) : null;
  // Sans cible, une étape geste ne peut pas se faire : elle devient une étape « OK ».
  const waitsForGesture = step.kind === "action" && spot !== null;
  // Geste déjà fait (ou revisité) : on peut continuer, ou le refaire / l'ajuster.
  const canContinue = !waitsForGesture || gestureMade || revisit;
  // Choix réel seulement sur un vrai match éclairé ; en démo il n'y a rien à valider.
  const offersChoice = step.kind === "choice" && spot !== null && !demo;
  const okLabel = step.kind === "info" ? (step.okLabel ?? "OK") : step.kind === "choice" && demo ? "OK" : "Continuer";
  const body = demo && step.demoBody ? step.demoBody : isGuest && step.guestBody ? step.guestBody : step.body;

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
      {spot ? (
        <div
          className={styles.spotlight}
          style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }}
          aria-hidden="true"
        />
      ) : (
        <div className={styles.dim} aria-hidden="true" />
      )}

      {/* Clics bloqués hors cible. Étape geste ou choix : quatre panneaux
          autour de la découpe, le trou laisse passer le doigt. Sinon : tout l'écran. */}
      {(waitsForGesture || offersChoice) && spot ? (
        <>
          <div className={styles.blocker} style={{ top: 0, left: 0, right: 0, height: spot.top }} />
          <div className={styles.blocker} style={{ top: spot.top + spot.height, left: 0, right: 0, bottom: 0 }} />
          <div className={styles.blocker} style={{ top: spot.top, left: 0, width: spot.left, height: spot.height }} />
          <div
            className={styles.blocker}
            style={{ top: spot.top, left: spot.left + spot.width, right: 0, height: spot.height }}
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
                {waitsForGesture ? "Continuer" : okLabel}
              </button>
            ) : null}
            <TourLinks onBack={onBack} onSkip={onSkip} />
          </div>
        )}
      </FocusTrap>
    </>
  );
}

/** Liens discrets sous la bulle : « Retour » (sauf étape 1) et « Passer le guide ». */
function TourLinks({ onBack, onSkip }: { onBack: (() => void) | undefined; onSkip: () => void }) {
  return (
    <div className={styles.links}>
      {onBack ? (
        <button type="button" className={styles.skip} onClick={onBack}>
          Retour
        </button>
      ) : null}
      <button type="button" className={styles.skip} onClick={onSkip}>
        Passer le guide
      </button>
    </div>
  );
}
