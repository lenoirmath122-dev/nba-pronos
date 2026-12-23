import styles from "./ProgressBar.module.css";

// Progression X/15 (Playoffs) ou X/7 (NBA Cup) — §10.1/§14. Nombre de séries
// dont le résultat réel est connu, calculé par lib/queries/bracket.ts.
// `label` optionnel (04/08/2026, onglet Stats du Profil) : le libellé
// d'accessibilité par défaut ("Progression : X sur Y") ne convient pas à
// tous les usages (ex. précision de pronos) — surchageable sans changer le
// comportement des appelants existants.
type ProgressBarProps = {
  filledCount: number;
  totalCount: number;
  label?: string;
  /** Texte visible au-dessus de la barre ; la barre est alors décorative. */
  caption?: string;
};

export function ProgressBar({ filledCount, totalCount, label, caption }: ProgressBarProps) {
  const percentage = totalCount > 0 ? Math.round((filledCount / totalCount) * 100) : 0;

  if (caption) {
    return (
      <div className={styles.captioned}>
        <span className={styles.caption}>{caption}</span>
        <span className={styles.track} aria-hidden="true">
          <span className={styles.fill} style={{ width: `${percentage}%` }} />
        </span>
      </div>
    );
  }

  return (
    <div className={styles.wrapper} aria-label={label ?? `Progression : ${filledCount} sur ${totalCount}`}>
      <span className={styles.track}>
        <span className={styles.fill} style={{ width: `${percentage}%` }} />
      </span>
      <span className={styles.label}>
        {filledCount}/{totalCount}
      </span>
    </div>
  );
}
