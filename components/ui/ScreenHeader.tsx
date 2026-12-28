import { CompactBar } from "./CompactBar";
import styles from "./ScreenHeader.module.css";

// Bandeau commun de Jouer, Classement et Chat (chantier habillage, lot 1) :
// pleine largeur, collé en haut, un trait en bas ; il défile avec la page,
// remplacé en haut par sa version d'une ligne (CompactBar).
// `children` = zone libre sous le titre (bandeau de la semaine).

type ScreenHeaderProps = {
  title: React.ReactNode;
  /** `p` quand l'écran porte déjà son titre principal ailleurs (Classement). */
  titleAs?: "h1" | "p";
  subtitle?: React.ReactNode;
  /** Pastille d'aide, à droite du titre. */
  help?: React.ReactNode;
  /** Action à droite (Bracket). */
  action?: React.ReactNode;
  /** Avant le titre (retour d'un salon de discussion). */
  leading?: React.ReactNode;
  /** La page a des marges latérales : le bandeau les annule. */
  bleed?: boolean;
  /** Version d'une ligne : texte à droite (sinon le sous-titre) et couleurs. */
  compactDetail?: React.ReactNode;
  compactColors?: string[];
  children?: React.ReactNode;
};

export function ScreenHeader({ title, titleAs: Title = "h1", subtitle, help, action, leading, bleed, compactDetail, compactColors, children }: ScreenHeaderProps) {
  return (
    <>
      <CompactBar title={title} detail={compactDetail ?? subtitle} leading={leading} colors={compactColors} />
      <header className={`${styles.header} ${bleed ? styles.bleed : ""} glass-card`}>
        <div className={styles.bar}>
          {leading}
          <div className={styles.heading}>
            <div className={styles.titleRow}>
              <Title className={styles.title}>{title}</Title>
              {help}
            </div>
            {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
          </div>
          {action}
        </div>
        {children}
      </header>
    </>
  );
}
