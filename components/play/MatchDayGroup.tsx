"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import type { MatchDay, UpcomingMatchRow } from "@/lib/queries/play";
import { UpcomingRow } from "./UpcomingRow";
import { nightShortTitle } from "@/lib/labels/matchNight";
import { StickyReminder } from "@/components/ui/StickyReminder";
import { alignInScroller, motionBehavior, revealMatchCard } from "./matchScroller";
import styles from "./MatchDayGroup.module.css";

// Une nuit de matchs = une ligne à faire glisser (27/12/2026, demande de
// l'utilisateur) : titre en grand, nombre de pronos prêts, une pastille par
// match (accès direct + fait / à faire), puis les cartes côte à côte, la
// suivante dépassant du bord. Au doigt comme aux flèches. Un seul match : ni pastille, ni flèche.

type MatchDayGroupProps = { day: MatchDay; maxBetPoints: number };

/** Part d'une carte à l'écran à partir de laquelle sa pastille est allumée. */
const VISIBLE_RATIO = 0.9;

const PILL_STATE: Record<UpcomingMatchRow["viewStatus"], { label: string; mark: string }> = {
  TODO: { label: "à faire", mark: "" },
  INCOMPLETE: { label: "incomplet", mark: "…" },
  READY: { label: "prêt", mark: "✓" },
  VALIDATED: { label: "validé", mark: "✓" },
};

const isDone = (match: UpcomingMatchRow) => match.viewStatus === "READY" || match.viewStatus === "VALIDATED";

function progressLabel(matches: UpcomingMatchRow[]): string {
  const done = matches.filter(isDone).length;
  if (matches.length === 1) return done === 1 ? "Prêt" : "À faire";
  return `${done}/${matches.length} prêts`;
}

type Position = { visible: string; atStart: boolean; atEnd: boolean };

export function MatchDayGroup({ day, maxBetPoints }: MatchDayGroupProps) {
  const { matches } = day;
  const isRow = matches.length > 1;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const pillsRef = useRef<HTMLUListElement>(null);
  // `visible` : rangs des cartes à l'écran, en texte pour que React ignore un état égal.
  const [position, setPosition] = useState<Position>({ visible: "0", atStart: true, atEnd: false });

  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const frame = scroller.getBoundingClientRect();
    if (frame.width === 0) return; // section repliée
    const visible: number[] = [];
    [...scroller.children].forEach((card, index) => {
      const box = card.getBoundingClientRect();
      const shown = Math.min(box.right, frame.right) - Math.max(box.left, frame.left);
      if (shown >= box.width * VISIBLE_RATIO) visible.push(index);
    });
    const next: Position = {
      visible: visible.join(","),
      atStart: scroller.scrollLeft <= 1,
      atEnd: scroller.scrollLeft >= scroller.scrollWidth - scroller.clientWidth - 1,
    };
    setPosition((previous) => {
      // Entre deux cartes, aucune n'est entière : la dernière pastille reste allumée.
      const shown = next.visible || previous.visible;
      return previous.visible === shown && previous.atStart === next.atStart && previous.atEnd === next.atEnd
        ? previous
        : { ...next, visible: shown };
    });
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!isRow || !scroller) return;
    scroller.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [isRow, measure, matches.length]);

  // Affiches sur une seule ligne, qui glisse : elle suit la carte à l'écran.
  // `scrollTo` et non `scrollIntoView`, qui ferait aussi bouger la page.
  useEffect(() => {
    const list = pillsRef.current;
    const pill = list?.children[Number(position.visible.split(",")[0])] as HTMLElement | undefined;
    if (!list || !pill || list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: pill.offsetLeft - (list.clientWidth - pill.offsetWidth) / 2, behavior: motionBehavior() });
  }, [position.visible]);

  // Lien vers un match (`/play#match-…`, notification) : le navigateur ne sait
  // pas toujours ouvrir la section repliée ni caler la ligne.
  useEffect(() => {
    function reveal() {
      const id = window.location.hash.slice(1);
      const card = id.startsWith("match-") ? document.getElementById(id) : null;
      if (card && scrollerRef.current?.contains(card)) revealMatchCard(card, "start", "auto");
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  const visible = position.visible.split(",").map(Number);
  const current = matches[visible[0]] ?? matches[0];
  const progressClass = matches.every(isDone) ? `${styles.progress} ${styles.progressDone}` : styles.progress;

  function goTo(index: number) {
    const card = scrollerRef.current?.children[index];
    if (card) alignInScroller(card, motionBehavior());
  }

  function handlePill(event: MouseEvent, index: number) {
    event.preventDefault();
    goTo(index);
  }

  return (
    <section className={styles.day} aria-label={day.label}>
      <StickyReminder level="night">
        <span className={styles.reminderLabel} aria-hidden="true">
          {nightShortTitle(day.key)}
        </span>
        {/* Carte à l'écran : au milieu d'une carte, ses équipes ne se voient plus. */}
        <span className={styles.reminderMatch} aria-hidden="true">
          {current.homeTeam.abbreviation}-{current.awayTeam.abbreviation}
          {PILL_STATE[current.viewStatus].mark && <span className={styles.mark}>{PILL_STATE[current.viewStatus].mark}</span>}
        </span>
        <span className={progressClass} aria-hidden="true">
          {progressLabel(matches)}
        </span>
      </StickyReminder>
      <div className={styles.head}>
        <div className={styles.topline}>
          <p className={styles.hint}>{day.hint}</p>
          <p className={progressClass}>{progressLabel(matches)}</p>
        </div>
        <h3 className={styles.dayLabel}>{day.label}</h3>
      </div>

      {isRow && (
        <div className={styles.nav}>
          <button
            type="button"
            className={styles.arrow}
            aria-label="Match précédent"
            disabled={position.atStart}
            onClick={() => goTo(Math.max(0, visible[0] - 1))}
          >
            ‹
          </button>
          <ul ref={pillsRef} className={styles.pills} aria-label="Matchs de la nuit">
            {matches.map((match, index) => {
              const state = PILL_STATE[match.viewStatus];
              const isVisible = visible.includes(index);
              return (
                <li key={match.matchId}>
                  <a
                    href={`#match-${match.matchId}`}
                    className={`${styles.pill}${isDone(match) ? ` ${styles.pillDone}` : ""}${isVisible ? ` ${styles.pillVisible}` : ""}`}
                    aria-label={`${match.homeTeam.name} contre ${match.awayTeam.name}, ${state.label}`}
                    aria-current={isVisible ? "true" : undefined}
                    onClick={(event) => handlePill(event, index)}
                  >
                    {match.homeTeam.abbreviation}-{match.awayTeam.abbreviation}
                    {state.mark && <span className={styles.mark}>{state.mark}</span>}
                  </a>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className={styles.arrow}
            aria-label="Match suivant"
            disabled={position.atEnd}
            onClick={() => goTo(Math.min(matches.length - 1, visible[0] + 1))}
          >
            ›
          </button>
        </div>
      )}

      <div ref={scrollerRef} className={isRow ? styles.row : undefined} data-match-scroller={isRow ? "" : undefined}>
        {matches.map((match) => (
          <UpcomingRow key={match.matchId} match={match} maxBetPoints={maxBetPoints} />
        ))}
      </div>
    </section>
  );
}
