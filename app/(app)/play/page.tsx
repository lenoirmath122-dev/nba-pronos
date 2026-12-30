import { ShowcaseProvider } from "@/components/badges/ShowcaseProvider";
import { getRowShowcases } from "@/lib/queries/badges";
import { Fragment } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { HOME_TITLE, pageMetadata } from "@/lib/seo";
import { competitionTagline, getPlayUpcoming } from "@/lib/queries/play";
import { EmptyState } from "@/components/home/EmptyState";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { WeekBanner } from "@/components/play/WeekBanner";
import { themeColors } from "@/lib/weeklyTheme/colors";
import { getCurrentWeekTheme, readWeekTheme } from "@/lib/weeklyTheme/read";
import { weekStarts } from "@/lib/weeklyTheme/week";
import { WeekSeparator, type WeekStart } from "@/components/play/WeekSeparator";
import { PlayTabs } from "@/components/play/PlayTabs";
import { BracketEntry } from "@/components/play/BracketEntry";
import { RuleHelpButton } from "@/components/regles/RuleHelpButton";
import { MatchBaremeGrid } from "@/components/regles/MatchBaremeGrid";
import { ValidateAllBanner } from "@/components/play/ValidateAllBanner";
import { MatchDayGroup } from "@/components/play/MatchDayGroup";
import { BeyondWindowSection } from "@/components/play/BeyondWindowSection";
import { maxBetPoints as maxBetPointsFor } from "@/components/play/betSlot";
import { LiveTicker } from "@/components/play/LiveTicker";
import { formatPronoRecap } from "@/lib/labels/pronos";
import { PendingActionReplay } from "@/components/auth/PendingActionReplay";
import { tooLateMessage } from "@/lib/auth/pendingAction";
import { getServerClient } from "@/lib/supabase/server";
import { TOUR_TARGETS } from "@/lib/tour/steps";
import styles from "./page.module.css";

// Onglet "Mes pronos" (à suivre) — SPEC_REFONTE_ONGLET_JOUER_V0_1 §3.
// Remplace l'ancien hub à cartes ET l'écran Matchs ET le segment "Récent" de
// l'ex-écran Mes pronos. Composant SERVEUR, aucun fetch client — la fenêtre,
// le tri et la dérivation d'état sont déjà calculés par
// lib/queries/play.ts::getPlayUpcoming ; cette page ne fait que composer.
//
// Les matchs commencés (réglés ou non) vivent dans l'onglet Résultats.

// Page d'accueil des invités (`/` y redirige) : indexée, titre et canonique
// repris de l'ancienne page d'accueil publique.
const base = pageMetadata({ title: "Jouer", path: "/play" });
export const metadata: Metadata = {
  ...base,
  title: { absolute: HOME_TITLE },
  openGraph: { ...base.openGraph, title: HOME_TITLE },
  twitter: { ...base.twitter, title: HOME_TITLE },
};

export default async function PlayUpcomingPage({ searchParams }: { searchParams?: Promise<{ tard?: string }> } = {}) {
  const data = await getPlayUpcoming();
  const tard = (await searchParams)?.tard;
  const lateMessage = tooLateMessage(tard);
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const lateNotice = (
    <>
      {user && <PendingActionReplay lateOnly />}
      {lateMessage && (
        <p className={`${styles.lateNotice} glass-card`} role="alert">
          {lateMessage} {tard === "bracket" && <Link href="/bracket">Voir le bracket</Link>}
        </p>
      )}
    </>
  );

  if (!data) {
    return (
      <div className={`${styles.page} photo-page`} data-tour-page="/play" data-tour-matches={0}>
        <ScreenHeader bleed title="Jouer" />
        {lateNotice}
        <EmptyState title="Aucune compétition en cours" subtitle="La prochaine arrive bientôt." />
      </div>
    );
  }

  const nights = [...data.days, ...data.daysBeyondWindow].map((day) => day.key);
  // Semaines à venir : seulement en Match du jour, seule compétition découpée ainsi.
  const starts = data.competitionType === "DAILY_MATCH" ? [...weekStarts(nights)] : [];
  const [week, ...weeks] = await Promise.all([
    getCurrentWeekTheme(data.competitionId),
    ...starts.map(async ([key, weekEndDate]): Promise<[string, WeekStart]> => [
      key,
      { weekEndDate, theme: await readWeekTheme(supabase, data.competitionId, weekEndDate) },
    ]),
  ]);
  const weekByNight = Object.fromEntries(weeks);
  const maxBetPoints = maxBetPointsFor(data.competitionType);
  const otherUserIds = new Set<string>();
  for (const match of [...data.days, ...data.daysBeyondWindow].flatMap((day) => day.matches)) {
    for (const other of match.others) otherUserIds.add(other.userId);
    for (const bet of match.betsWithoutProno) otherUserIds.add(bet.userId);
  }
  const showcases = Object.fromEntries(await getRowShowcases([...otherUserIds], 1).catch(() => new Map()));
  const hasUpcoming = data.days.length > 0;
  const hasBeyondWindow = data.daysBeyondWindow.length > 0;
  const isEmpty = !hasUpcoming && !hasBeyondWindow;

  const readyMatches = data.days
    .flatMap((day) => day.matches)
    .filter((match) => match.viewStatus === "READY")
    .map((match) => ({
      matchId: match.matchId,
      // "READY" garantit vainqueur et écart déjà enregistrés.
      recap:
        match.myWinnerTeamId === match.homeTeam.id
          ? formatPronoRecap(match.homeTeam.abbreviation, match.awayTeam.abbreviation, match.myMargin ?? 0)
          : formatPronoRecap(match.awayTeam.abbreviation, match.homeTeam.abbreviation, match.myMargin ?? 0),
    }));

  return (
    <ShowcaseProvider showcases={showcases}>
    {/* data-tour-page : la page est rendue, le guide peut conclure qu'une cible
        manque vraiment ; data-tour-matches : y a-t-il des matchs à venir ? */}
    <div
      className={`${styles.page} photo-page`}
      data-tour-page="/play"
      data-tour-matches={[...data.days, ...data.daysBeyondWindow].reduce((sum, day) => sum + day.matches.length, 0)}
    >
      <ScreenHeader
        bleed
        title="Jouer"
        help={
          <RuleHelpButton title="Barème par match" label="Comment sont notés les pronos" tourTarget={TOUR_TARGETS.matchBareme}>
            <MatchBaremeGrid daily={data.competitionType === "DAILY_MATCH"} />
          </RuleHelpButton>
        }
        subtitle={competitionTagline(data.competitionName, data.competitionSchedule)}
        compactDetail={week?.name}
        compactColors={week?.teams.map((team) => themeColors(team.abbreviation)?.solid ?? "transparent")}
        action={<BracketEntry />}
      >
        {week && <WeekBanner theme={week} />}
      </ScreenHeader>
      {lateNotice}
      <PlayTabs active="UPCOMING" />

      {isEmpty ? (
        <EmptyState
          title="Aucun match à pronostiquer pour l'instant"
          subtitle="Les prochaines affiches s'afficheront ici dès qu'elles seront connues."
          action={<Link href="/play/results">Voir les résultats</Link>}
        />
      ) : (
        <>
          <ValidateAllBanner readyMatches={readyMatches} />

          {data.days.map((day) => (
            <Fragment key={day.key}>
              {weekByNight[day.key] && <WeekSeparator {...weekByNight[day.key]} />}
              <MatchDayGroup day={day} maxBetPoints={maxBetPoints} />
            </Fragment>
          ))}

          {hasBeyondWindow && (
            <BeyondWindowSection days={data.daysBeyondWindow} maxBetPoints={maxBetPoints} weekByNight={weekByNight} />
          )}
        </>
      )}

      <LiveTicker liveScores={data.liveScores} days={data.days} cupStartsAt={data.cupStartsAt} />
    </div>
    </ShowcaseProvider>
  );
}
