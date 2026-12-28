import type { ReactNode } from "react";
import { StickyReminder } from "./StickyReminder";
import styles from "./CompactBar.module.css";

// En-tête d'un onglet en une ligne, gardé en haut quand on défile. À poser juste
// avant le grand en-tête (ScreenHeader et SubPageHeader le font déjà).

type CompactBarProps = {
  title: ReactNode;
  /** À droite, coupé par « … » s'il manque de place. */
  detail?: ReactNode;
  /** Retour, avant le titre : reste utilisable. */
  leading?: ReactNode;
  /** Semaine à thème : une couleur par équipe, en fond. */
  colors?: string[];
};

export function CompactBar({ title, detail, leading, colors }: CompactBarProps) {
  const themed = Boolean(colors?.length);
  return (
    <StickyReminder level="bar">
      {themed && (
        <span className={styles.colors} aria-hidden="true">
          {colors!.map((color, index) => (
            <span key={index} style={{ background: color }} />
          ))}
        </span>
      )}
      {leading}
      <span className={themed ? `${styles.text} ${styles.onColors}` : styles.text} aria-hidden="true">
        <span className={styles.title}>{title}</span>
        {detail && <span className={themed ? styles.week : styles.detail}>{detail}</span>}
      </span>
    </StickyReminder>
  );
}
