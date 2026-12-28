import { redirect } from "next/navigation";
import { PROFILE_MENU_URL } from "@/lib/nav/profileMenu";
import { LegacyAccountRedirect } from "@/components/profile/LegacyAccountRedirect";
import { getServerClient } from "@/lib/supabase/server";
import { getProfileData } from "@/lib/queries/profile";
import { getProfileBadges, getRowShowcases } from "@/lib/queries/badges";
import { getCompetitionHistory } from "@/lib/queries/history";
import { getMyLeagues, toInvitableLeagues } from "@/lib/queries/leagues";
import { InviteFriend } from "@/components/invite/InviteFriend";
import { getProfileMenuSummary } from "@/lib/actions/profileMenu";
import { SubPageShell } from "@/components/ui/SubPageShell";
import { isBadgeUnlocked } from "@/lib/badges/display";
import { ShowcaseEditor } from "@/components/profile/ShowcaseEditor";
import { ProfileHeader } from "@/components/profile/ProfileHeader";
import { ProfileTabsNav } from "@/components/profile/ProfileTabsNav";
import { parseProfileTab } from "@/lib/nav/profileTabs";
import { StatsPanel, parseStatsSection } from "@/components/profile/StatsPanel";
import { BadgesTab } from "@/components/badges/BadgesTab";
import { HistorySection } from "@/components/profile/HistorySection";
import { MyPronosHistory } from "@/components/profile/MyPronosHistory";
import { WeeklyPalmares } from "@/components/profile/WeeklyPalmares";
import { getMyPronos } from "@/lib/queries/myPronos";
import { getWeeklyPalmares } from "@/lib/queries/weeklyPalmares";
import { parseShownCount } from "@/lib/history/myPronos";
import { formatRank, formatRankOf } from "@/lib/format/rank";
import { LeaguesSection } from "@/components/profile/LeaguesSection";
import profileStyles from "@/components/profile/profileShared.module.css";

// « Mon profil » (Lot 3a du chantier Profil & badges) : en-tête commun puis 4
// onglets Stats · Badges · Historique · Palmarès · Ligues, `?tab=`. Remplace /stats,
// /profile/historique et /profile/ligues, qui redirigent ici. Les anciennes
// URLs `?tab=compte` / `?tab=admin` gardent leur redirection.
type ProfileSearchParams = {
  tab?: string;
  section?: string;
  ligue?: string;
  n?: string;
  profileError?: string;
  leagueError?: string;
  leagueJoined?: string;
  newLeagueName?: string;
  newLeagueCode?: string;
};

export default async function ProfilePage({ searchParams }: { searchParams: Promise<ProfileSearchParams> }) {
  const sp = await searchParams;
  if (sp.tab === "admin") redirect("/admin");
  // ?tab=compte#settings-xxx : le hash n'arrive pas au serveur, redirection côté client.
  if (sp.tab === "compte") return <LegacyAccountRedirect />;
  // Ancienne adresse du palmarès hebdo (sous-onglet des Stats).
  if (sp.section === "palmares" && sp.tab !== "palmares") redirect("/profile?tab=palmares");

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const tab = parseProfileTab(sp.tab);
  const shown = parseShownCount(sp.n);

  // Toutes les lectures partent ensemble (onglets lents, 23/12) : une seule
  // pour l'onglet affiché ; les ligues servent aussi à « Inviter un ami »,
  // présent partout. En-tête : mêmes chiffres que le panneau Profil.
  const leaguesRead = getMyLeagues();
  const [profile, summary, showcases, badges, pronos, history, weekly, myLeagues, invitableLeagues] = await Promise.all([
    getProfileData(),
    getProfileMenuSummary().catch(() => null),
    getRowShowcases([user.id], 3).catch(() => new Map()),
    getProfileBadges().catch(() => null),
    tab === "historique" ? getMyPronos(shown) : null,
    tab === "palmares" ? getCompetitionHistory() : null,
    tab === "palmares" ? getWeeklyPalmares(supabase, user.id) : null,
    leaguesRead,
    leaguesRead.then(toInvitableLeagues),
  ]);
  if (!profile) redirect(PROFILE_MENU_URL);
  const leagues = tab === "ligues" ? myLeagues : null;
  const unlockedBadges = badges ? badges.categories.flatMap((category) => category.badges).filter(isBadgeUnlocked) : [];
  const chips = [
    ...(summary?.rank != null
      ? [{ label: `${formatRankOf(summary.rank, summary.rankTotal)} au général · ${summary.points ?? 0} pts`, accent: true }]
      : []),
    ...(summary?.badgeCount != null && summary.badgeTotal != null
      ? [{ label: `${summary.badgeCount} badge${summary.badgeCount > 1 ? "s" : ""} débloqué${summary.badgeCount > 1 ? "s" : ""} sur ${summary.badgeTotal}` }]
      : []),
    ...(summary?.bestRank != null ? [{ label: `Meilleur rang : ${formatRank(summary.bestRank)}` }] : []),
  ];

  return (
    <SubPageShell title="Mon profil">
      <ProfileHeader
        userId={user.id}
        pseudo={profile.pseudo}
        avatarUrl={profile.avatarUrl}
        favoriteTeam={profile.favoriteTeam}
        isAdmin={profile.isAdmin}
        bio={profile.bio}
        showcase={showcases.get(user.id) ?? []}
        showcaseSlot={
          badges && (
            <ShowcaseEditor pinned={badges.pinnedBadges} unlocked={unlockedBadges} />
          )
        }
        chips={chips}
        editHref="/profile/modifier"
        badgesHref="/profile?tab=badges"
      />
      <InviteFriend leagues={invitableLeagues} />
      <ProfileTabsNav active={tab} />

      {sp.profileError && (
        <p className={profileStyles.error} role="alert">
          {sp.profileError}
        </p>
      )}

      {tab === "stats" && <StatsPanel section={parseStatsSection(sp.section)} ligue={sp.ligue} />}
      {tab === "badges" && badges && (
        <section className={`${profileStyles.section} glass-card`} aria-label="Badges">
          <BadgesTab data={badges} />
        </section>
      )}
      {pronos && (
        <MyPronosHistory
          pronos={pronos.pronos}
          competitionBonuses={pronos.competitionBonuses}
          hasMore={pronos.hasMore}
          shown={shown}
        />
      )}
      {weekly && (
        <section className={`${profileStyles.section} glass-card`} aria-label="Palmarès hebdo">
          <h2 className={profileStyles.sectionTitle}>Palmarès hebdo</h2>
          <WeeklyPalmares data={weekly} variant="self" />
        </section>
      )}
      {history && (
        <>
          <h2 className={profileStyles.sectionTitle}>Compétitions terminées</h2>
          <HistorySection history={history} />
        </>
      )}
      {leagues && (
        <LeaguesSection
          leagues={leagues}
          error={sp.leagueError}
          joinedName={sp.leagueJoined}
          newLeagueName={sp.newLeagueName}
          newLeagueCode={sp.newLeagueCode}
        />
      )}
    </SubPageShell>
  );
}
