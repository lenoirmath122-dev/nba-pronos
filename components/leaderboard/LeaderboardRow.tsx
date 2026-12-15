"use client";

import { memo, type ReactNode } from "react";
import type { LeaderboardRow as RowData, RankTrend, SortKey } from "@/lib/queries/leaderboard";
import { clickableRowProps } from "@/lib/hooks/clickableRow";
import styles from "./LeaderboardRow.module.css";

// Une ligne du classement (§6/§7). Composant CONTRÔLÉ depuis LeaderboardRowList
// (15/08/2026, était un useState local ici avant l'accordéon — cf. son
// commentaire d'en-tête pour la raison du déplacement). Le badge de
// correction porte l'infobulle native du navigateur (`title`) sur desktop ;
// sur mobile il n'y a pas de hover, donc pas d'infobulle : le tap déplie déjà
// la ligne via le bouton (§7, aucune logique dédiée nécessaire). Même patron
// repris pour le badge de tendance de rang (13/08/2026, ci-dessous).
type LeaderboardRowProps = {
  row: RowData;
  /** Avatar + pseudo + vitrine, rendus côté serveur (PlayerIdentity size="row"). */
  identity: ReactNode;
  /** Vitrine (PlayerBadges), à gauche des points. */
  badges?: ReactNode;
  sortKey: SortKey;
  expanded: boolean;
  onToggle: (userId: string) => void;
};

function detailColClass(column: SortKey, sortKey: SortKey): string {
  return column === sortKey ? `${styles.colDetail} ${styles.colActive}` : styles.colDetail;
}

// Même comparaison que detailColClass, appliquée aux sous-totaux du bandeau
// déplié (15/08/2026) : sur desktop TOUTE la grille est masquée en CSS (déjà
// visible dans la ligne, cf. .subtotals) ; sur mobile seul le sous-total qui
// correspond à la colonne triée fait doublon avec la ligne (colActive y reste
// visible même en dessous de 768px) — les 3 autres restent inédits.
function subtotalClass(column: SortKey, sortKey: SortKey): string {
  return column === sortKey ? `${styles.subtotal} ${styles.subtotalActive}` : styles.subtotal;
}

// Rappel des autres scores sous le pseudo, MOBILE UNIQUEMENT (04/12/2026) :
// sur mobile la ligne n'affiche que le score de la vue active (Général,
// Matchs ou Bracket) ; les deux autres restent lisibles ici, chacun dans la
// couleur de sa vue. Masqué en desktop, où toutes les colonnes sont visibles.
const LENS_SUBLINE: { key: SortKey; label: string; points: (row: RowData) => number }[] = [
  { key: "total", label: "Général", points: (row) => row.totalPoints },
  { key: "matchesBets", label: "Matchs", points: (row) => row.matchesPoints + row.betsPoints },
  { key: "bracket", label: "Bracket", points: (row) => row.bracketPoints },
];

function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? "s" : ""}`;
}

function pluralExactMargins(count: number): string {
  return count > 1 ? `${count} écarts exacts` : `${count} écart exact`;
}

// Ratio paris réussis/tentés + difficulté moyenne entre parenthèses
// (15/08/2026, demandé après coup — même registre que « dont Écarts » :
// inédit, expansion uniquement). "Tenté" = résolu (WON/LOST, cf.
// betsAttempted/lib/queries/leaderboard.ts) — un pari encore en attente de
// résolution n'est pas encore un essai jugé.
function betsSuccessLine(attempted: number, won: number, avgDifficulty: number | null): string {
  if (attempted === 0) return "Aucun prono résolu";
  const ratio = `${won}/${attempted} prono${attempted > 1 ? "s" : ""} réussi${attempted > 1 ? "s" : ""}`;
  if (avgDifficulty === null) return ratio;
  const difficultyText = avgDifficulty.toFixed(1).replace(".", ",");
  return `${ratio} (difficulté moyenne ${difficultyText})`;
}

function ordinal(rank: number): string {
  return rank === 1 ? "1er" : `${rank}e`;
}

// Préfixe temporel (16/08/2026, bug d'audit corrigé) : le dernier snapshot
// disponible n'est pas forcément celui d'hier (si le cron quotidien a raté
// un jour) — `daysAgo` (lib/queries/leaderboard.ts) dit la vérité au lieu
// d'afficher "Hier" à tort.
function dayPrefix(daysAgo: number): string {
  return daysAgo <= 1 ? "Hier" : `Il y a ${daysAgo} jours`;
}

function trendTitle(trend: RankTrend): string {
  switch (trend.kind) {
    case "up":
      return `${dayPrefix(trend.daysAgo)} : ${ordinal(trend.previousRank)} — a progressé de ${trend.delta} place${trend.delta > 1 ? "s" : ""}`;
    case "down":
      return `${dayPrefix(trend.daysAgo)} : ${ordinal(trend.previousRank)} — a reculé de ${trend.delta} place${trend.delta > 1 ? "s" : ""}`;
    case "flat":
      return trend.daysAgo <= 1 ? "Même rang qu'hier" : `Même rang il y a ${trend.daysAgo} jours`;
    case "unavailable":
      return "Pas d'historique de rang avant aujourd'hui";
  }
}

function trendLine(trend: RankTrend): string {
  // Même texte que le title, mais TOUJOURS lisible (expansion) — le title
  // natif n'existe pas au tap sur mobile, même raison que le badge correction.
  return trendTitle(trend);
}

function TrendBadge({ trend }: { trend: RankTrend }) {
  const title = trendTitle(trend);
  if (trend.kind === "up") {
    return (
      <span className={styles.trendUp} title={title}>
        ▲{trend.delta}
      </span>
    );
  }
  if (trend.kind === "down") {
    return (
      <span className={styles.trendDown} title={title}>
        ▼{trend.delta}
      </span>
    );
  }
  if (trend.kind === "flat") {
    return (
      <span className={styles.trendFlat} title={title}>
        =
      </span>
    );
  }
  return (
    <span className={styles.trendFlat} title={title}>
      –
    </span>
  );
}

// p1-29 (feuille de route Phase 1) : memo() -- combiné à la référence
// stable de `onToggle` posée dans LeaderboardRowList, une ligne dont `row`/
// `expanded`/`sortKey` n'ont pas changé ne se re-rend plus quand une AUTRE
// ligne est dépliée/repliée (avant : les 2 re-rendaient tout l'accordéon,
// closure inline recréée à chaque clic).
export const LeaderboardRow = memo(function LeaderboardRow({ row, identity, badges, sortKey, expanded, onToggle }: LeaderboardRowProps) {
  const correctionTitle =
    row.adminCorrectionsCount > 0
      ? `${plural(row.adminCorrectionsCount, "élément")} corrigé${row.adminCorrectionsCount > 1 ? "s" : ""} par un admin, sur requête`
      : undefined;

  // Top 3 (13/08/2026) : filet d'accent en dégradé d'opacité, PAS d'or —
  // --color-champion est réservé au champion du bracket (§17), "nulle part
  // ailleurs". Clé sur la VALEUR du rang (pas l'index de ligne) : des
  // ex-aequo au rang 2 partagent la même émphase, cohérent avec la
  // numérotation sportive 1,2,2,4 (§9).
  const topRank = row.rank <= 3 ? row.rank : undefined;

  // Restructuré le 30/07/2026 (bouton -> div) : le pseudo devient un vrai
  // <Link> vers /players/[userId] (demandé par l'utilisateur, actif sur
  // toutes les pages) — un <a> imbriqué dans un <button> est invalide en
  // HTML, d'où le passage à un conteneur cliquable non-bouton.
  return (
    <div
      className={[styles.wrapper, row.isInactive && styles.rowInactive, row.isCurrentUser && styles.wrapperMe]
        .filter(Boolean)
        .join(" ")}
      data-top-rank={topRank}
      data-lens={sortKey}
    >
      <div
        {...clickableRowProps(() => onToggle(row.userId))}
        id={row.isCurrentUser ? "me-row" : undefined}
        className={styles.row}
        aria-expanded={expanded}
      >
        <span className={styles.colRank}>
          <span className={topRank ? styles.rankNum : undefined}>{row.rank}</span>
          {row.rankTrend && <TrendBadge trend={row.rankTrend} />}
        </span>

        <span className={styles.colPlayer}>
          {/* Le pseudo (lien) et les écussons (pop-over, rendu en portail mais
              remonté par React) ne doivent ni déplier la ligne au clic ni
              l'activer à Entrée/Espace. */}
          <span
            role="presentation"
            className={styles.identity}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {identity}
          </span>
          {row.isInactive && <span className={styles.inactiveTag}>inactif</span>}
          {row.adminCorrectionsCount > 0 && (
            <span className={styles.correctionBadge} title={correctionTitle} aria-hidden="true" />
          )}
          <span className={styles.lensSubline}>
            {LENS_SUBLINE.filter((lens) => lens.key !== sortKey)
              .slice(0, 2)
              .map((lens) => (
                <span key={lens.key} className={styles.lensSublineItem} data-lens={lens.key}>
                  {lens.label} <strong>{lens.points(row)}</strong>
                </span>
              ))}
          </span>
        </span>

        {badges && (
          <span
            role="presentation"
            className={styles.colBadges}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {badges}
          </span>
        )}

        <span
          className={sortKey === "total" ? `${styles.colTotal} ${styles.totalBand}` : styles.colTotal}
        >
          {row.totalPoints}
        </span>
        <span className={detailColClass("matches", sortKey)}>{row.matchesPoints}</span>
        <span className={detailColClass("bracket", sortKey)}>{row.bracketPoints}</span>
        <span className={detailColClass("bets", sortKey)}>{row.betsPoints}</span>
        <span className={detailColClass("form", sortKey)}>{row.formPoints}</span>
        {/* Vue mobile « Matchs » : cumul pronos de matchs + paris (05/12/2026).
            Masqué en desktop, où les deux colonnes restent séparées. */}
        {sortKey === "matchesBets" && (
          <span className={`${styles.colLens} ${styles.colActive}`}>{row.matchesPoints + row.betsPoints}</span>
        )}

        <span className={styles.chevron} aria-hidden="true">
          {expanded ? "⌃" : "⌄"}
        </span>
      </div>

      {expanded && (
        <div className={styles.detail}>
          <div className={styles.subtotals}>
            <div className={subtotalClass("matches", sortKey)}>
              <span className={styles.subtotalLabel}>Matchs</span>
              <span className={styles.subtotalValue}>{row.matchesPoints}</span>
            </div>
            <div className={subtotalClass("bracket", sortKey)}>
              <span className={styles.subtotalLabel}>Bracket</span>
              <span className={styles.subtotalValue}>{row.bracketPoints}</span>
            </div>
            <div className={subtotalClass("bets", sortKey)}>
              <span className={styles.subtotalLabel}>Pronos</span>
              <span className={styles.subtotalValue}>{row.betsPoints}</span>
            </div>
            <div className={subtotalClass("form", sortKey)}>
              <span className={styles.subtotalLabel}>Forme (7 j)</span>
              <span className={styles.subtotalValue}>{row.formPoints}</span>
            </div>
          </div>

          {/* « dont Écarts » vit dans l'expansion, pas en 6e puce (§6). */}
          <p className={styles.detailLine}>dont {pluralExactMargins(row.exactMarginsCount)}</p>
          {row.bonusPoints > 0 && <p className={styles.detailLine}>dont +{row.bonusPoints} pts de Combo de Noël</p>}

          {/* Ratio paris + difficulté moyenne (15/08/2026) : même raison que
              ci-dessus, aucun équivalent affiché dans la ligne repliée. */}
          <p className={styles.detailLine}>
            {betsSuccessLine(row.betsAttempted, row.betsWon, row.betsAvgDifficulty)}
          </p>

          {/* Tendance en clair (13/08/2026) : même raison que la correction
              ci-dessous — le title du badge n'existe pas au tap mobile. */}
          {row.rankTrend && <p className={styles.trendLine}>{trendLine(row.rankTrend)}</p>}

          {row.adminCorrectionsCount > 0 && (
            <p className={styles.correctionLine}>
              {plural(row.adminCorrectionsCount, "élément")} corrigé
              {row.adminCorrectionsCount > 1 ? "s" : ""} par un admin, sur requête
            </p>
          )}
        </div>
      )}
    </div>
  );
});
