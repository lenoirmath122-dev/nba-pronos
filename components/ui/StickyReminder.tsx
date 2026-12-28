"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./StickyReminder.module.css";

// Rappel d'une ligne, collé en haut de l'écran dès que le grand bloc qui le
// SUIT dans la page est passé (28/12/2026, demande de l'utilisateur) : titre de
// l'onglet (`bar`) et, sur Jouer, nuit en cours juste en dessous (`night`).
// Posé par-dessus la page : rien ne bouge quand il apparaît. Le parent est en
// `position: relative` et borne le rappel : une nuit chasse la précédente.
// Textes à masquer aux lecteurs d'écran : le grand bloc dit déjà la même chose.

type StickyReminderProps = { level: "bar" | "night"; children: ReactNode };

export function StickyReminder({ level, children }: StickyReminderProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const [passed, setPassed] = useState(false);

  useEffect(() => {
    const rail = railRef.current;
    const strip = rail?.firstElementChild as HTMLElement | null | undefined;
    const block = rail?.nextElementSibling;
    if (!strip || !block || typeof IntersectionObserver === "undefined") return;
    const offset = Math.round((parseFloat(getComputedStyle(strip).top) || 0) + strip.offsetHeight);
    // Marge du bas immense : tout ce qui est plus bas compte comme « pas encore
    // passé ». Sinon un saut direct (lien vers un match) ne déclenche rien.
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        // Hauteur nulle : section repliée.
        setPassed(!entry.isIntersecting && entry.boundingClientRect.height > 0);
      },
      { rootMargin: `-${offset}px 0px 1000000px 0px` }
    );
    observer.observe(block);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={railRef} className={`${styles.rail} ${styles[level]}`}>
      <div className={styles.strip} data-shown={passed ? "" : undefined}>
        {children}
      </div>
    </div>
  );
}
