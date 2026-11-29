"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { bubbleMaxHeight, placeBubble, spotlightBox, type Box, type Viewport } from "@/lib/tour/geometry";
import {
  advanceTourProgress,
  isTourDisabled,
  parseTourProgress,
  readTourRaw,
  resolveTourStartIndex,
  subscribeTourStorage,
  writeTourProgress,
} from "@/lib/tour/state";
import { tourStepMatchesRoute, tourTargetSelector, type TourStep } from "@/lib/tour/steps";
import styles from "./GuidedTour.module.css";

// Visite guidée « projecteur » (chantier CHANTIER_GUIDE_INTERACTIF, lot 1 :
// moteur seul). Fond assombri percé autour de l'élément `data-tour` de l'étape,
// bulle au-dessus ou en dessous, clics bloqués hors de la découpe. Étape `info` :
// bouton « OK » ; étape `action` : la découpe laisse passer le geste et on
// avance quand le composant émet l'événement attendu (emitTourEvent).
//
// Avancement mémorisé sur l'appareil (lib/tour/state.ts) : rien n'est rendu
// côté serveur ni à l'hydratation, le guide apparaît au premier rendu client.
// Pas encore monté dans app/(app)/layout.tsx (lots 2 et 4) ; la coordination
// avec les autres popups (WeeklyPopupProvider) vient au lot 4.

/** Délai d'attente d'une cible absente (liste en chargement) avant de montrer la bulle seule. */
const TARGET_WAIT_MS = 4000;

type GuidedTourProps = {
  /** Étapes déjà filtrées pour ce joueur (visibleTourSteps). */
  steps: readonly TourStep[];
  onEnd?: (outcome: "done" | "skipped") => void;
};

export function GuidedTour({ steps, onEnd }: GuidedTourProps) {
  const pathname = usePathname();
  // `undefined` = rendu serveur / hydratation : on ne sait pas encore, on ne montre rien.
  const raw = useSyncExternalStore(subscribeTourStorage, readTourRaw, () => undefined);
  const disabled = useSyncExternalStore(subscribeTourStorage, isTourDisabled, () => true);
  const stepIds = useMemo(() => steps.map((step) => step.id), [steps]);

  const index =
    raw === undefined ? null : resolveTourStartIndex({ disabled, progress: parseTourProgress(raw), stepIds });

  const advance = useCallback(() => {
    if (index === null) return;
    const next = advanceTourProgress(index, stepIds);
    writeTourProgress(next);
    if (next.status === "done") onEnd?.("done");
  }, [index, stepIds, onEnd]);

  const skip = useCallback(() => {
    writeTourProgress({ status: "skipped" });
    onEnd?.("skipped");
  }, [onEnd]);

  const step = index === null ? undefined : steps[index];
  if (index === null || !step || !tourStepMatchesRoute(step, pathname)) return null;

  return createPortal(
    <TourStepView
      key={step.id}
      step={step}
      position={index + 1}
      total={steps.length}
      onAdvance={advance}
      onSkip={skip}
    />,
    document.body
  );
}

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
function useTargetLayout(target: string): { layout: Layout | null; timedOut: boolean } {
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
        element.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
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

    schedule();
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
      window.clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [target]);

  return { layout, timedOut };
}

type TourStepViewProps = {
  step: TourStep;
  position: number;
  total: number;
  onAdvance: () => void;
  onSkip: () => void;
};

function TourStepView({ step, position, total, onAdvance, onSkip }: TourStepViewProps) {
  const { layout, timedOut } = useTargetLayout(step.target);
  const rect = layout?.rect ?? null;

  // Étape geste : le composant signale que c'est fait.
  useEffect(() => {
    if (step.kind !== "action") return;
    const eventName = step.advanceOn;
    window.addEventListener(eventName, onAdvance);
    return () => window.removeEventListener(eventName, onAdvance);
  }, [step, onAdvance]);

  // Cible pas encore là : on attend sans rien bloquer, puis bulle seule (jamais coincé).
  if (!layout || (!rect && !timedOut)) return null;

  const titleId = `tour-title-${step.id}`;
  const bodyId = `tour-body-${step.id}`;
  const spot = rect ? spotlightBox(rect, layout.viewport) : null;
  // Sans cible, une étape geste ne peut pas se faire : elle devient une étape « OK ».
  const waitsForGesture = step.kind === "action" && spot !== null;
  const okLabel = step.kind === "info" ? (step.okLabel ?? "OK") : "Continuer";

  let bubbleStyle: CSSProperties | undefined;
  if (spot) {
    const placement = placeBubble(spot, layout.viewport);
    bubbleStyle =
      placement.side === "below"
        ? { top: placement.top, maxHeight: bubbleMaxHeight(placement, layout.viewport) }
        : { bottom: placement.bottom, maxHeight: bubbleMaxHeight(placement, layout.viewport) };
  }

  return (
    <div className={styles.root}>
      {spot ? (
        <div
          className={styles.spotlight}
          style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }}
          aria-hidden="true"
        />
      ) : (
        <div className={styles.dim} aria-hidden="true" />
      )}

      {/* Clics bloqués hors cible. Étape geste : quatre panneaux autour de la
          découpe, le trou laisse passer le doigt. Sinon : tout l'écran. */}
      {waitsForGesture && spot ? (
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
      >
        <p className={styles.progress} aria-label={`Étape ${position} sur ${total}`}>
          {position}/{total}
        </p>
        <h2 id={titleId} className={styles.title}>
          {step.title}
        </h2>
        <p id={bodyId} className={styles.body}>
          {step.body}
        </p>
        {waitsForGesture ? (
          <p className={styles.hint}>À toi de jouer : fais-le sur l&apos;élément éclairé.</p>
        ) : null}
        {/* Ordre DOM : action principale d'abord (FocusTrap y met le focus),
            « Passer » affiché à gauche par le CSS. */}
        <div className={styles.actions}>
          {waitsForGesture ? null : (
            <button type="button" className={styles.primary} onClick={onAdvance}>
              {okLabel}
            </button>
          )}
          <button type="button" className={styles.skip} onClick={onSkip}>
            Passer le guide
          </button>
        </div>
      </FocusTrap>
    </div>
  );
}
