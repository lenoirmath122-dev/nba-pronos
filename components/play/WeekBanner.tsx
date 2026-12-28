import Image from "next/image";
import { themeColors } from "@/lib/weeklyTheme/colors";
import { weekRangeLabel } from "@/lib/weeklyTheme/week";
import type { WeekTheme } from "@/lib/weeklyTheme/read";
import styles from "./WeekBanner.module.css";

// Logo blanc en transparence. Par défaut on éclaircit ses gris ; les logos à
// dominante sombre sont passés en négatif (le détail reste lisible) ou, quand
// ils n'ont pas de fond plein, en silhouette blanche. Choisi sur planche des 30.
const SILHOUETTE = new Set(["MIA", "POR", "SAS", "UTA"]);
const NEGATIVE = new Set(["BKN", "CHA", "CHI", "CLE", "DEN", "LAC", "MEM", "MIL", "MIN", "OKC", "PHX", "TOR"]);

function logoClass(abbreviation: string): string {
  if (SILHOUETTE.has(abbreviation)) return `${styles.logo} ${styles.silhouette}`;
  if (NEGATIVE.has(abbreviation)) return `${styles.logo} ${styles.negative}`;
  return styles.logo;
}

// Semaine dans le bandeau de Jouer (maquette maquette-bandeau-v2.png) : une
// zone en diagonale par équipe (couleur + logo en transparence), un voile
// sombre, puis dates, équipes, nom et question. Une photo par zone pourra
// remplacer le logo plus tard sans changer cette structure.
export function WeekBanner({ theme }: { theme: WeekTheme }) {
  const teams = theme.teams.map((team) => team.nickname).join(" · ");
  return (
    <section className={styles.banner} aria-label={theme.name}>
      <div className={styles.zones} aria-hidden="true">
        {theme.teams.map(({ abbreviation }) => (
          <span key={abbreviation} className={styles.zone} style={{ background: themeColors(abbreviation)?.solid }}>
            <Image
              src={`/logos/teams/${abbreviation}.svg`}
              alt=""
              width={160}
              height={160}
              unoptimized
              className={logoClass(abbreviation)}
            />
          </span>
        ))}
      </div>
      <div className={styles.text}>
        <p className={styles.meta}>
          {/* Sans nom saisi, le titre est déjà la liste des équipes. */}
          {theme.name === teams ? weekRangeLabel(theme.weekEndDate) : `${weekRangeLabel(theme.weekEndDate)} · ${teams}`}
        </p>
        <p className={styles.name}>{theme.name}</p>
        {theme.question && <p className={styles.question}>{theme.question}</p>}
      </div>
    </section>
  );
}
