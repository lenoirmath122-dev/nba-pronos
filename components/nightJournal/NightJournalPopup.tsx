"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Backdrop } from "@/components/ui/Backdrop";
import { FocusTrap } from "@/components/ui/FocusTrap";
import type { NightJournalView, ThemeKey } from "@/lib/nightJournal/content";
import { AllPronos } from "./AllPronos";
import { LeagueTab } from "./LeagueTab";
import { MyNight } from "./MyNight";
import type { JournalNames } from "./types";
import s from "./NightJournal.module.css";

type TabKey = "me" | "league";

export type NightJournalPopupProps = {
  view: NightJournalView;
  names: JournalNames;
  onClose: () => void;
  /** Force le thème éditorial (aperçus admin) ; sinon celui de l'édition. */
  themeOverride?: ThemeKey;
  /** Appelé au clic sur l'action principale (le lien s'ouvre ensuite). */
  onPrimaryAction?: () => void;
};

function Ornament({ theme }: { theme: ThemeKey }) {
  const common = { className: s.ornament, viewBox: "0 0 24 24", width: 22, height: 22, "aria-hidden": true, focusable: false } as const;
  if (theme === "christmas")
    return (
      <svg {...common}>
        <path fill="currentColor" d="m12 2 2.1 6.2 6.5.1-5.2 3.9 2 6.2L12 14.6l-5.4 3.8 2-6.2-5.2-3.9 6.5-.1z" />
      </svg>
    );
  if (theme === "nba_cup")
    return (
      <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M7 3h10v5a5 5 0 0 1-10 0zM7 5H4v1a3 3 0 0 0 3 3M17 5h3v1a3 3 0 0 1-3 3M12 13v4M8 21h8M9 17h6" />
      </svg>
    );
  if (theme === "playoffs")
    return (
      <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3c1 3 4 4.5 4 8a4 4 0 0 1-8 0c0-1.5.6-2.5 1.5-3.5C10 9 11 9 11 7c0-1.5.2-2.8 1-4zM9 20h6" />
      </svg>
    );
  return (
    <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8" />
    </svg>
  );
}

export function NightJournalPopup({ view, names, onClose, themeOverride, onPrimaryAction }: NightJournalPopupProps) {
  const { content, me } = view;
  const theme = themeOverride ?? content.themeKey;
  const [tab, setTab] = useState<TabKey>(me ? "me" : "league");
  const [screen, setScreen] = useState<"journal" | "pronos">("journal");
  const titleId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});

  // La page derrière ne défile plus tant que le Journal est ouvert.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const scrollTop = useCallback(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, []);
  const select = useCallback(
    (next: TabKey) => {
      setTab(next);
      scrollTop();
    },
    [scrollTop],
  );
  const openPronos = useCallback(() => {
    setScreen("pronos");
    scrollTop();
  }, [scrollTop]);
  const backToJournal = useCallback(() => {
    setScreen("journal");
    scrollTop();
  }, [scrollTop]);

  // Échap : revient du plein écran avant de fermer.
  const handleEscape = useCallback(() => {
    if (screen === "pronos") backToJournal();
    else onClose();
  }, [screen, backToJournal, onClose]);

  const tabs: { key: TabKey; label: string }[] = me
    ? [
        { key: "me", label: "Ma nuit" },
        { key: "league", label: "La nuit de la ligue" },
      ]
    : [];
  function onTabKey(event: React.KeyboardEvent, index: number) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    select(tabs[next].key);
    tabRefs.current[tabs[next].key]?.focus();
  }

  const action = content.primaryAction;
  const full = screen === "pronos";

  return createPortal(
    <Backdrop className={s.backdrop} onClose={handleEscape}>
      <FocusTrap
        className={`${s.paper} ${full ? s.full : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-journal-theme={theme}
        onClose={handleEscape}
      >
        <header className={s.head}>
          <div className={s.nameplate}>
            <Ornament theme={theme} />
            <div className={s.nameText}>
              <p id={titleId} className={s.name}>
                {full ? "Tous les pronos de la nuit" : "Le Journal de la nuit"}
              </p>
              <p className={s.edition}>{content.editionLabel}</p>
            </div>
            <button type="button" className={s.close} onClick={onClose}>
              Fermer
            </button>
          </div>
          {content.week ? (
            <div className={s.week}>
              <p className={s.weekName}>{content.week.name}</p>
              <div className={s.weekLine} aria-hidden="true">
                {content.week.colors.map((color) => (
                  <span key={color} style={{ background: color }} />
                ))}
              </div>
            </div>
          ) : null}
          {!full && tabs.length > 0 ? (
            <div className={s.tabs} role="tablist" aria-label="Éditions du Journal">
              {tabs.map((t, i) => (
                <button
                  key={t.key}
                  ref={(el) => {
                    tabRefs.current[t.key] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`${titleId}-tab-${t.key}`}
                  aria-selected={tab === t.key}
                  aria-controls={`${titleId}-panel`}
                  tabIndex={tab === t.key ? 0 : -1}
                  className={s.tab}
                  onClick={() => select(t.key)}
                  onKeyDown={(e) => onTabKey(e, i)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          ) : null}
        </header>

        <div
          ref={bodyRef}
          className={s.scroll}
          id={`${titleId}-panel`}
          role={!full && tabs.length > 0 ? "tabpanel" : undefined}
          aria-labelledby={!full && tabs.length > 0 ? `${titleId}-tab-${tab}` : undefined}
          tabIndex={-1}
        >
          {content.provisional && !full ? (
            <p className={s.provisional} role="note">
              Résultats provisoires : certains paris ne sont pas encore arbitrés, les points peuvent encore bouger.
            </p>
          ) : null}
          {full ? (
            <AllPronos matches={content.allPronos} names={names} meId={me?.userId ?? null} />
          ) : tab === "me" && me ? (
            <MyNight me={me} onOpenLeague={() => select("league")} />
          ) : (
            <LeagueTab content={content} names={names} onOpenAllPronos={openPronos} />
          )}
        </div>

        <footer className={s.foot}>
          {full ? (
            <button type="button" className={s.primary} onClick={backToJournal}>
              Retour au Journal
            </button>
          ) : (
            <>
              {action ? (
                <Link href={action.href} className={s.primary} onClick={onPrimaryAction ?? onClose}>
                  {action.label}
                </Link>
              ) : null}
              <button type="button" className={action ? s.secondary : s.primary} onClick={onClose}>
                {action ? "Plus tard" : "Fermer"}
              </button>
            </>
          )}
        </footer>
      </FocusTrap>
    </Backdrop>,
    document.body,
  );
}
