import { ShowcaseProvider } from "@/components/badges/ShowcaseProvider";
import { getRowShowcases } from "@/lib/queries/badges";
import Link from "next/link";
import { getPlayResults, DEFAULT_RESULTS_LIMIT } from "@/lib/queries/play";
import { getMyLeagues } from "@/lib/queries/leagues";
import { getNextKickoff } from "@/lib/queries/home";
import { EmptyState } from "@/components/home/EmptyState";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { WeekBanner } from "@/components/play/WeekBanner";
import { themeColors } from "@/lib/weeklyTheme/colors";
import { getCurrentWeekTheme } from "@/lib/weeklyTheme/read";
import { PlayTabs } from "@/components/play/PlayTabs";
import { BracketEntry } from "@/components/play/BracketEntry";
import { DateStrip } from "@/components/play/DateStrip";
import { FilterBar } from "@/components/play/FilterBar";
import { LeagueScopeChips } from "@/components/play/LeagueScopeChips";
import { LockedRow } from "@/components/play/LockedRow";
import { XmasComboLine } from "@/components/play/XmasComboLine";
import { maxBetPoints } from "@/components/play/betSlot";
import { LiveSubscriber } from "@/components/play/LiveSubscriber";
import { buildResultsPath } from "@/components/play/urls";
import styles from "./page.module.css";

// Onglet "Résultats" — SPEC_REFONTE_ONGLET_JOUER_V0_1 §5. Remplace le segment
// "Historique" de l'ex-écran Mes pronos ET le segment "Terminés" de l'ex-
// écran Mes paris (qui devient une conséquence de la segmentation par match,
// §5.3). Contient tout match commencé (`scheduled_at <= now`), réglé ou en
// attente du résultat ; Mes pronos ne garde que les matchs à venir.
// Composant SERVEUR, aucun fetch client.
//
// searchParams est une Promise en Next.js 16 — attendue avant lecture.
type SearchParams = {
  date?: string;
  series?: string;
  limit?: string;
  ligue?: string;
  correctionMatchId?: string;
  correctionError?: string;
  betId?: string;
  betError?: string;
};

export default async function PlayResultsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const limit = sp.limit ? Number(sp.limit) : undefined;

  const [data, myLeagues] = await Promise.all([
    getPlayResults({ date: sp.date, seriesId: sp.series, limit, leagueId: sp.ligue ?? null }),
    getMyLeagues(),
  ]);

  if (!data) {
    return (
      <div className={`${styles.page} photo-page`} data-tour-page="/play/results">
        <ScreenHeader bleed title="Jouer" />
        <EmptyState title="Aucune compétition en cours" subtitle="La prochaine arrive bientôt." />
      </div>
    );
  }

  const otherUserIds = new Set<string>();
  const week = await getCurrentWeekTheme(data.competitionId);
  for (const row of data.rows) {
    for (const other of row.others) otherUserIds.add(other.userId);
    for (const bet of row.otherBets) otherUserIds.add(bet.userId);
  }
  const showcases = Object.fromEntries(await getRowShowcases([...otherUserIds], 1).catch(() => new Map()));

  const filter = { date: sp.date ?? null, seriesId: sp.series ?? null };
  const hasFilter = Boolean(filter.date || filter.seriesId);
  // Aucun match commencé : l'état vide renvoie vers le prochain prono.
  const nextKickoff = data.rows.length === 0 && !hasFilter ? await getNextKickoff() : null;

  // Sert de redirection après le dépôt d'une requête de correction (prono ou
  // pari), réussie ou non — sans les paramètres d'erreur.
  const returnTo = buildResultsPath({ date: filter.date, seriesId: filter.seriesId, limit, leagueId: data.scopeLeagueId });

  return (
    <ShowcaseProvider showcases={showcases}>
    <div className={`${styles.page} photo-page`} data-tour-page="/play/results">
      <ScreenHeader
        bleed
        title="Jouer"
        compactDetail={week?.name}
        compactColors={week?.teams.map((team) => themeColors(team.abbreviation)?.solid ?? "transparent")}
        action={<BracketEntry />}
      >
        {week && <WeekBanner theme={week} />}
      </ScreenHeader>
      <PlayTabs active="RESULTS" />

      <LeagueScopeChips
        myLeagues={myLeagues}
        activeLeagueId={data.scopeLeagueId}
        date={filter.date}
        seriesId={filter.seriesId}
        limit={limit}
      />
      <DateStrip dates={data.availableDates} activeDate={filter.date} seriesId={filter.seriesId} leagueId={data.scopeLeagueId} />
      {/* Match du jour : une série technique par jour, aucun libellé ne doit
          parler de série (cadrage §5) : pas de filtre Série. */}
      {data.competitionType !== "DAILY_MATCH" && (
        <FilterBar availableSeries={data.availableSeries} seriesId={filter.seriesId} date={filter.date} leagueId={data.scopeLeagueId} />
      )}

      {data.xmasCombo && <XmasComboLine combo={data.xmasCombo} />}

      {nextKickoff ? (
        <EmptyState
          title={`Premier match ${nextKickoff.home}–${nextKickoff.away} ${nextKickoff.when}`}
          subtitle="Tes pronos apparaîtront ici après le coup d'envoi."
          action={
            <Link href={`/play#match-${nextKickoff.matchId}`} className={styles.emptyAction}>
              Faire mon prono
            </Link>
          }
        />
      ) : data.rows.length === 0 ? (
        <EmptyState
          title={hasFilter ? "Aucun match pour ce filtre." : "Aucun match verrouillé pour l'instant."}
          subtitle={hasFilter ? "Retire le filtre pour voir tout l'historique." : "Tes pronos apparaîtront ici après le coup d'envoi."}
        />
      ) : (
        <LiveSubscriber
          seed={data.rows
            .filter((row) => row.liveState !== "FINISHED" && row.liveState !== "CANCELLED")
            .map((row) => ({
              matchId: row.matchId,
              liveState: row.liveState,
              homeScore: row.homeScore,
              awayScore: row.awayScore,
            }))}
        >
          <div className={styles.list}>
            {data.rows.map((row) => (
              <LockedRow
                key={row.matchId}
                row={row}
                returnTo={returnTo}
                maxBetPoints={maxBetPoints(data.competitionType)}
                forceOpenPredictionCorrection={sp.correctionMatchId === row.matchId}
                predictionCorrectionError={sp.correctionMatchId === row.matchId ? sp.correctionError : undefined}
                forceOpenBetCorrection={Boolean(row.bet && sp.betId === row.bet.betId)}
                betCorrectionError={row.bet && sp.betId === row.bet.betId ? sp.betError : undefined}
              />
            ))}
          </div>
        </LiveSubscriber>
      )}

      {data.hasMore && (
        <Link
          href={buildResultsPath({
            date: filter.date,
            seriesId: filter.seriesId,
            limit: (limit ?? DEFAULT_RESULTS_LIMIT) + DEFAULT_RESULTS_LIMIT,
            leagueId: data.scopeLeagueId,
          })}
          className={styles.loadMore}
        >
          Charger plus
        </Link>
      )}
    </div>
    </ShowcaseProvider>
  );
}
