"use client";

import { useEffect, useId, useRef, useState } from "react";
import styles from "./NewsPostCard.module.css";

// Texte d'une info, replié à quelques lignes (.collapsed). « Afficher plus »
// n'apparaît que si du texte est réellement coupé à cette largeur d'écran :
// c'est une mesure, d'où le composant client.
export function NewsPostBody({ text }: { text: string }) {
  const id = useId();
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const element = ref.current;
    // Déplié : rien n'est coupé, on garde la dernière mesure.
    if (!element || expanded) return;
    const observer = new ResizeObserver(() => setOverflows(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, text]);

  function toggle() {
    // Au repli, le haut de l'info revient à l'écran si on l'avait dépassé.
    if (expanded) ref.current?.closest("article")?.scrollIntoView({ block: "nearest" });
    setExpanded(!expanded);
  }

  return (
    <>
      <p ref={ref} id={id} className={`${styles.body} ${expanded ? "" : styles.collapsed}`}>
        {text}
      </p>
      {overflows && (
        <button type="button" className={styles.more} aria-expanded={expanded} aria-controls={id} onClick={toggle}>
          {expanded ? "Afficher moins" : "Afficher plus"}
        </button>
      )}
    </>
  );
}
