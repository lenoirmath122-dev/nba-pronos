"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { useIsValidatedDialogOpen } from "@/components/ui/ValidatedDialog";
import {
  useIsGuidedTourOpen,
  useIsNightJournalBusy,
  useIsOnboardingGuideOpen,
  useSetXmasCupPopupOpen,
} from "@/components/weeklyPopup/WeeklyPopupProvider";
import { getMyXmasCupPopup } from "@/lib/actions/xmas-cup-popup";
import { nextParisMidnightMs } from "@/lib/nbaCupPopup/dismissal";
import { MARGIN_BONUS_DISPLAY_TIERS, MATCH_WINNER_POINTS } from "@/lib/scoring/engine";
import { XMAS_COMBO_TIERS, formatMultiplier } from "@/lib/scoring/xmasCombo";
import type { XmasCupPopupAudience, XmasCupPopupState } from "@/lib/xmasCupPopup/eligibility";
import {
  XMAS_CUP_POPUP_DISABLED_KEY,
  closedStorageKey,
  doneStorageKey,
  isXmasCupPopupHidden,
  snoozeStorageKey,
} from "@/lib/xmasCupPopup/dismissal";
import { LottieLayer } from "./LottieLayer";
import styles from "./XmasCupPopup.module.css";

// Popup « Christmas Cup » (chantier du 14/12/2026,
// Cadrage/Suivi/chantiers/CHANTIER_POPUP_CHRISTMAS_CUP.md). Visiteurs et
// connectés, à chaque ouverture tant que le bouton principal n'a pas été
// cliqué, jusqu'au coup d'envoi du dernier match du 25. Aucun lot à gagner.
// Même cycle que NbaCupPopupWatcher ; « vu » côté client seulement (dismissal.ts).

// Pas de délai (trafic publicitaire, 15/12/2026) : la lecture part dès le
// montage, déjà après l'affichage de la page.
const INITIAL_DELAY_MS = 0;

// Valeurs du barème lues dans le code, jamais recopiées.
const MAX_MARGIN_POINTS = Math.max(...MARGIN_BONUS_DISPLAY_TIERS.map((tier) => tier.points));
const POINTS_RANGE = `${MATCH_WINNER_POINTS} à ${MATCH_WINNER_POINTS + MAX_MARGIN_POINTS}`;
const COMBO_TIERS_ASC = [...XMAS_COMBO_TIERS].sort((a, b) => a.goodWinners - b.goodWinners);
const COMBO_WINNERS = COMBO_TIERS_ASC.map((tier) => tier.goodWinners).join(", ").replace(/, (\d+)$/, " ou $1");
const COMBO_MULTIPLIERS = COMBO_TIERS_ASC.map((tier) => formatMultiplier(tier.multiplier))
  .join(", ")
  .replace(/, ([^,]+)$/, " ou $1");

const BULLETS: string[] = [
  "Du 17 au 25/12 : un match NBA chaque soir, puis les 5 matchs du Christmas Day (pas de match le 24).",
  "Tous les matchs sont déjà ouverts : pronostique quand tu veux, jusqu'au coup d'envoi.",
  `Vainqueur + écart (${POINTS_RANGE} pts) et un prono perso par match.`,
  `Combo de Noël : ${COMBO_WINNERS} bons vainqueurs le 25 → points du jour ${COMBO_MULTIPLIERS}.`,
];

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function hiddenFor(audience: XmasCupPopupAudience): boolean {
  return isXmasCupPopupHidden({
    disabled: readLocal(XMAS_CUP_POPUP_DISABLED_KEY) === "1",
    done: readLocal(doneStorageKey(audience)) === "1",
    snoozedUntil: readLocal(snoozeStorageKey(audience)),
    closedThisSession: readSession(closedStorageKey(audience)) === "1",
    nowMs: Date.now(),
  });
}

function write(storage: "local" | "session", key: string, value: string) {
  try {
    (storage === "local" ? window.localStorage : window.sessionStorage).setItem(key, value);
  } catch {
    // Stockage indisponible : au pire la popup revient, sans gravité.
  }
}

export function XmasCupPopupWatcher() {
  const [pending, setPending] = useState<XmasCupPopupState | null>(null);
  const validatedDialogOpen = useIsValidatedDialogOpen();
  const onboardingOpen = useIsOnboardingGuideOpen();
  const tourOpen = useIsGuidedTourOpen();
  // Le Journal de la nuit passe avant (hors provider : faux).
  const journalBusy = useIsNightJournalBusy();
  const setProviderOpen = useSetXmasCupPopupOpen();

  const check = useCallback(async () => {
    if (readLocal(XMAS_CUP_POPUP_DISABLED_KEY) === "1") {
      setProviderOpen(false);
      return;
    }
    let result: XmasCupPopupState | null = null;
    try {
      result = await getMyXmasCupPopup();
    } catch {
      result = null;
    }
    if (!result || hiddenFor(result.audience)) {
      setProviderOpen(false);
      return;
    }
    setPending(result);
  }, [setProviderOpen]);

  useEffect(() => {
    const initial = window.setTimeout(() => void check(), INITIAL_DELAY_MS);
    return () => window.clearTimeout(initial);
  }, [check]);

  const close = useCallback(
    (mode: "session" | "tomorrow" | "done") => {
      if (pending) {
        const { audience } = pending;
        if (mode === "done") write("local", doneStorageKey(audience), "1");
        else {
          write("session", closedStorageKey(audience), "1");
          if (mode === "tomorrow") write("local", snoozeStorageKey(audience), String(nextParisMidnightMs(Date.now())));
        }
      }
      setPending(null);
      setProviderOpen(false);
    },
    [pending, setProviderOpen]
  );

  const isUser = pending?.audience === "user";
  // Visiteur : la popup passe AVANT la visite guidée (qui se met en pause tant
  // qu'un dialogue est ouvert, GuidedTour.tsx). Connecté : elle l'attend.
  if (!pending || validatedDialogOpen || onboardingOpen || journalBusy || (isUser && tourOpen)) return null;

  return (
    <ModalDialog title="Christmas Cup" hideTitle onClose={() => close("session")}>
      <div className={styles.card}>
        <Garland />
        <div className={styles.hero}>
          <Snow />
          <XmasVisual />
          <div className={styles.heroText}>
            <p className={styles.headline}>
              <span className={styles.titleWords}>
                Christmas{" "}
                <span className={styles.cupWord}>
                  <LottieLayer src="/xmas/santa-hat.json" className={styles.hat} staticFrame={0} />
                  Cup
                </span>
              </span>{" "}
              🎄
            </p>
          </div>
        </div>

        <ul className={styles.list}>
          {BULLETS.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>

        <p className={styles.note}>
          Classement remis à zéro, inscriptions ouvertes jusqu&apos;au 25. Jeu gratuit, sans argent.
        </p>

        <div className={styles.actions}>
          <Link href={isUser ? "/play" : "/signup"} className={styles.primary} onClick={() => close("done")}>
            {isUser ? "C'est parti" : "Créer mon compte gratuitement"}
          </Link>
          <button type="button" className={styles.secondary} onClick={() => close("tomorrow")}>
            Plus tard
          </button>
          <Link href="/regles#match-du-jour" className={styles.rules} onClick={() => close("session")}>
            Toutes les règles
          </Link>
        </div>
      </div>
    </ModalDialog>
  );
}

// Visuel maison (pas de logo officiel) : sapin, étoile et flocons.
function XmasVisual() {
  return (
    <svg className={styles.visual} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <g className={styles.flakes} fill="none" strokeWidth="2.5" strokeLinecap="round">
        <path d="M14 18v8M10 22h8M82 30v8M78 34h8M76 10v6M73 13h6" />
      </g>
      <g className={styles.tree}>
        <path d="M48 14 66 40H57l14 22H59l15 22H22l15-22H25l14-22h-9z" />
        <rect x="44" y="84" width="8" height="8" rx="1.5" className={styles.trunk} />
      </g>
      <path className={styles.star} d="m48 6 2.6 5.4 5.9.8-4.3 4.1 1 5.9L48 19.4l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />
      <g className={styles.baubles}>
        <circle cx="44" cy="46" r="3" />
        <circle cx="54" cy="60" r="3" />
        <circle cx="40" cy="72" r="3" />
        <circle cx="58" cy="76" r="3" />
      </g>
    </svg>
  );
}

const BULB_COLORS = ["#e5484d", "#f5b83d", "#3fae6a", "#4f8ff7"];
const BULBS = Array.from({ length: 12 }, (_, i) => i);

// Guirlande lumineuse décorative le long du bord supérieur (clignotement
// coupé par prefers-reduced-motion dans le CSS).
function Garland() {
  return (
    <svg className={styles.garland} viewBox="0 0 240 20" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path className={styles.wire} d="M0 3Q10 14 20 3T40 3T60 3T80 3T100 3T120 3T140 3T160 3T180 3T200 3T220 3T240 3" fill="none" strokeWidth="1.2" />
      {BULBS.map((i) => (
        <circle
          key={i}
          className={styles.bulb}
          style={{ animationDelay: `${(i % 4) * 0.4}s` }}
          cx={10 + i * 20}
          cy="10"
          r="3.2"
          fill={BULB_COLORS[i % BULB_COLORS.length]}
        />
      ))}
    </svg>
  );
}

// Neige CSS légère (flocons de 5 à 10 px) qui tombe DERRIÈRE le visuel et le
// titre, dans la carte du haut. Positions et rythmes fixes (pas de hasard :
// même rendu serveur / client). Coupée par prefers-reduced-motion.
const FLAKES = Array.from({ length: 16 }, (_, i) => ({
  left: `${(i * 37 + 8) % 96}%`,
  size: 5 + ((i * 3) % 6),
  duration: 5 + ((i * 7) % 5),
  delay: -((i * 5) % 9),
}));

function Snow() {
  return (
    <div className={styles.snow} aria-hidden="true">
      {FLAKES.map((flake, i) => (
        <span
          key={i}
          className={styles.flake}
          style={{
            left: flake.left,
            width: flake.size,
            height: flake.size,
            animationDuration: `${flake.duration}s`,
            animationDelay: `${flake.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
