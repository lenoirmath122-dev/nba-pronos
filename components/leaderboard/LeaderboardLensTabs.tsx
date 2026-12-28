"use client";

import Link from "next/link";
import { usePersonalBets } from "@/components/competitions/PersonalBets";
import type { SortDirection, SortKey } from "@/lib/queries/leaderboard";
import { leaderboardHref, type LeaderboardView } from "@/lib/leaderboard/href";
import styles from "./LeaderboardLensTabs.module.css";

// Trois vues du classement, MOBILE UNIQUEMENT (04/12/2026) : Général, Matchs,
// Bracket. Remplacent sur mobile l'en-tête du tableau et son sélecteur de
// colonne (MobileSortSelect, retiré) : on voit d'un coup d'œil quel
// classement on regarde. Ce sont les tris existants (`?tri=`), chacun avec sa
// couleur (tokens --color-lens-*) et son propre rang (applyLensRank).
// Re-taper la vue active inverse le sens, comme un en-tête de colonne.
// Paris et Forme restent triables sur desktop et visibles dans le détail
// déplié d'une ligne.

const LENSES: { key: SortKey; label: string; caption: string }[] = [
  { key: "total", label: "Général", caption: "Matchs + bracket + pronos perso" },
  // Vue Matchs = pronos de matchs + paris (05/12/2026), tri dédié
  // `matchesBets` : la colonne Matchs du desktop garde son tri seul.
  { key: "matchesBets", label: "Matchs", caption: "Pronos de matchs + pronos perso" },
  { key: "bracket", label: "Bracket", caption: "Points du bracket" },
];

type LeaderboardLensTabsProps = {
  sortKey: SortKey;
  sortDirection: SortDirection;
  leagueId: string | null;
  vue?: LeaderboardView;
};

export function LeaderboardLensTabs({ sortKey, sortDirection, leagueId, vue }: LeaderboardLensTabsProps) {
  const activeLens = LENSES.find((lens) => lens.key === sortKey);
  const personalBets = usePersonalBets();
  const caption = personalBets ? activeLens?.caption : activeLens?.caption.replace(" + pronos perso", "");

  return (
    <div className={styles.wrapper}>
      <nav className={styles.tabs} aria-label="Type de classement">
        {LENSES.map((lens) => {
          const isActive = lens.key === sortKey;
          const direction: SortDirection = isActive && sortDirection === "desc" ? "asc" : "desc";
          return (
            <Link
              key={lens.key}
              href={leaderboardHref({ vue, tri: lens.key, ordre: direction, ligue: leagueId })}
              className={isActive ? `${styles.tab} ${styles.tabActive}` : styles.tab}
              data-lens={lens.key}
              aria-current={isActive ? "page" : undefined}
            >
              {lens.label}
              {isActive && sortDirection === "asc" && (
                <span className={styles.caret} aria-label="ordre croissant">
                  ▴
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <p className={styles.caption}>
        {caption ?? "Choisis un classement"} · touche une ligne pour le détail
      </p>
    </div>
  );
}
