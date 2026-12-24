import { StatsTabsNav } from "@/components/stats/StatsTabsNav";
import { getProfileStats } from "@/lib/queries/stats";
import { getMyLeagues } from "@/lib/queries/leagues";
import { LeagueScopeChips } from "@/components/profile/LeagueScopeChips";
import { BetHistory } from "@/components/profile/BetHistory";
import { EvolutionChart } from "@/components/profile/EvolutionChart";
import { getMyBetHistory } from "@/lib/queries/betHistory";
import { getPointsEvolution } from "@/lib/queries/pointsEvolution";
import { ProgressBar } from "@/components/bracket/ProgressBar";
import { formatRank } from "@/lib/format/rank";
import profileStyles from "@/components/profile/profileShared.module.css";

// Onglet Stats de « Mon profil » (Lot 3a) : le contenu de l'ancienne page
// /stats, repris tel quel (refonte de l'onglet = chantier séparé). Les 5
// sections se choisissent par `?section=` ; badges et palmarès ont leur onglet.
export const STATS_SECTIONS = [
  { key: "precision", label: "Précision" },
  { key: "comparaison", label: "Comparaison" },
  { key: "evolution", label: "Évolution" },
  { key: "paris", label: "Pronos perso" },
] as const;

export type StatsSection = (typeof STATS_SECTIONS)[number]["key"];

export function parseStatsSection(value: string | undefined): StatsSection {
  return STATS_SECTIONS.find((t) => t.key === value)?.key ?? "precision";
}

export const STATS_SECTION_BASE = "/profile?tab=stats&section=";

export async function StatsPanel({ section, ligue }: { section: StatsSection; ligue?: string }) {
  const tab = section;
  // `stats` est scopée à la compétition ACTIVE.
  const [stats, statsLeagues, pointsEvolution, betHistory] = await Promise.all([
    getProfileStats(ligue),
    tab === "comparaison" || tab === "evolution" ? getMyLeagues() : [],
    tab === "evolution" ? getPointsEvolution(ligue) : null,
    tab === "paris" ? getMyBetHistory() : null,
  ]);

  return (
    <>
      <StatsTabsNav tabs={STATS_SECTIONS} active={tab} basePath={STATS_SECTION_BASE} />

      {!stats.hasActiveCompetition && (
        <section className={`${profileStyles.section} glass-card`}>
          <p className={profileStyles.fieldLabel}>Aucune compétition en cours.</p>
        </section>
      )}

      {stats.hasActiveCompetition && tab === "precision" && (
        <section className={`${profileStyles.section} glass-card`} aria-label="Précision">
          <div className={profileStyles.totalHero}>
            <span className={profileStyles.totalHeroValue}>{stats.pointsBreakdown.totalPoints}</span>
            <span className={profileStyles.totalHeroLabel}>points en {stats.competitionName}</span>
          </div>
          {stats.accuracy.totalScoredPredictions === 0 ? (
            <p className={profileStyles.fieldLabel}>Pas encore de match noté en {stats.competitionName}.</p>
          ) : (
            <>
              <p className={profileStyles.fieldLabel}>
                Ta précision, c&rsquo;est la part de matchs où tu as trouvé le bon vainqueur.
              </p>
              <ProgressBar
                filledCount={stats.accuracy.correctWinners}
                totalCount={stats.accuracy.totalScoredPredictions}
                caption={`Bons vainqueurs : ${stats.accuracy.correctWinners} sur ${stats.accuracy.totalScoredPredictions} (${stats.accuracy.winnerAccuracyPct} %)`}
              />
              <ProgressBar
                filledCount={stats.accuracy.exactMargins}
                totalCount={stats.accuracy.totalScoredPredictions}
                caption={`Écarts exacts : ${stats.accuracy.exactMargins} sur ${stats.accuracy.totalScoredPredictions}`}
              />
            </>
          )}
          <div className={profileStyles.statGrid}>
            <div className={profileStyles.statCard}>
              <span className={profileStyles.statCardLabel}>Points matchs</span>
              <span className={profileStyles.statCardValue}>{stats.pointsBreakdown.matchesPoints}</span>
            </div>
            <div className={profileStyles.statCard}>
              <span className={profileStyles.statCardLabel}>Points bracket</span>
              <span className={profileStyles.statCardValue}>{stats.pointsBreakdown.bracketPoints}</span>
            </div>
            <div className={profileStyles.statCard}>
              <span className={profileStyles.statCardLabel}>Points pronos perso</span>
              <span className={profileStyles.statCardValue}>{stats.pointsBreakdown.betsPoints}</span>
            </div>
          </div>
          <p className={profileStyles.fieldLabel}>
            {"Le bracket, c'est ton tableau des playoffs : tu y choisis qui passe chaque tour."}
          </p>
        </section>
      )}

      {stats.hasActiveCompetition && tab === "comparaison" && (
        <section className={`${profileStyles.section} glass-card`} aria-label="Comparaison">
          <LeagueScopeChips myLeagues={statsLeagues} activeLeagueId={stats.comparison.scopeLeagueId} />
          <div className={profileStyles.compareRow}>
            <span>
              <span className={profileStyles.compareRank}>
                {stats.rank.value !== null ? formatRank(stats.rank.value) : "—"}
              </span>
              <span className={profileStyles.compareRankTotal}>
                {" "}
                sur {stats.rank.totalPlayers} joueur{stats.rank.totalPlayers > 1 ? "s" : ""}, classement{" "}
                {stats.comparison.scopeLeagueName ?? "général"} de la compétition
              </span>
            </span>
            <span className={profileStyles.compareDelta}>
              {stats.comparison.deltaVsAverage >= 0 ? "+" : ""}
              {stats.comparison.deltaVsAverage} pts vs moyenne ({stats.comparison.othersAveragePoints})
            </span>
          </div>
        </section>
      )}

      {stats.hasActiveCompetition && tab === "evolution" && pointsEvolution && (
        <section className={`${profileStyles.section} glass-card`} aria-label="Évolution">
          <LeagueScopeChips myLeagues={statsLeagues} activeLeagueId={ligue ?? null} section="evolution" />
          <EvolutionChart data={pointsEvolution} />
        </section>
      )}

      {stats.hasActiveCompetition && tab === "paris" && (
        <section className={`${profileStyles.section} glass-card`} aria-label="Pronos perso">
          {stats.betRecord.resolvedCount === 0 ? (
            <p className={profileStyles.fieldLabel}>Aucun prono perso résolu pour l&rsquo;instant.</p>
          ) : (
            <>
              <div className={profileStyles.betRecordRow}>
                <div className={profileStyles.betStat}>
                  <span className={profileStyles.betStatValueWon}>{stats.betRecord.wonCount}</span>
                  <span className={profileStyles.betStatLabel}>Gagnés</span>
                </div>
                <div className={profileStyles.betStat}>
                  <span className={profileStyles.betStatValueLost}>{stats.betRecord.lostCount}</span>
                  <span className={profileStyles.betStatLabel}>Perdus</span>
                </div>
                <div className={profileStyles.betStat}>
                  <span className={profileStyles.betStatValue}>{stats.betRecord.winRatePct}%</span>
                  <span className={profileStyles.betStatLabel}>Réussite</span>
                </div>
              </div>
              {stats.betRecord.bestWin && (
                <div className={profileStyles.bestWin}>
                  <span className={profileStyles.bestWinTag}>Plus gros coup</span>
                  <span className={profileStyles.bestWinDesc}>« {stats.betRecord.bestWin.description} »</span>
                  <span className={profileStyles.bestWinMeta}>
                    {stats.betRecord.bestWin.difficultyLabel} · +{stats.betRecord.bestWin.points} pts
                  </span>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {betHistory && (
        <section
          id="liste-pronos-perso"
          className={`${profileStyles.section} glass-card`}
          aria-label="Historique des pronos perso"
        >
          <h2 className={profileStyles.fieldLabel}>Historique de tous mes pronos perso</h2>
          {betHistory.length === 0 ? (
            <p className={profileStyles.fieldLabel}>Aucun prono perso résolu pour l&rsquo;instant.</p>
          ) : (
            <BetHistory items={betHistory} />
          )}
        </section>
      )}

    </>
  );
}
