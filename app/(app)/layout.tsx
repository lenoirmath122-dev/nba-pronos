import { PersonalBetsProvider } from "@/components/competitions/PersonalBets";
import { personalBetsEnabled } from "@/lib/competitions/personalBets";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { touchLastSeen } from "@/lib/admin/lastSeen";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { getNavBadgeData } from "@/lib/queries/home";
import { getRecentAdminValidatedBets } from "@/lib/queries/bets";
import { TabBar } from "@/components/nav/TabBar";
import { PushHeartbeat } from "@/components/push/PushHeartbeat";
import { GuestTabBar } from "@/components/nav/GuestTabBar";
import { GuestPhotoTheme } from "@/components/theme/GuestPhotoTheme";
import { AuthGateProvider } from "@/components/auth/AuthGateProvider";
import { UnsavedGuardProvider } from "@/lib/hooks/useUnsavedGuard";
import { ToastProvider } from "@/components/ui/Toast";
import { ValidatedDialogProvider } from "@/components/ui/ValidatedDialog";
import { ValidatedBetsWatcher } from "@/components/bets/ValidatedBetsWatcher";
import { NewBadgesWatcher } from "@/components/badges/NewBadgesWatcher";
import { OnboardingGuide } from "@/components/onboarding/OnboardingGuide";
import { AdminPopupWatcher } from "@/components/adminPopup/AdminPopupWatcher";
import { WeeklyPopupProvider } from "@/components/weeklyPopup/WeeklyPopupProvider";
import { WeeklyPopupWatcher } from "@/components/weeklyPopup/WeeklyPopupWatcher";
import { NbaCupPopupWatcher } from "@/components/nbaCupPopup/NbaCupPopupWatcher";
import { AnnouncementPopupWatcher } from "@/components/announcements/AnnouncementPopupWatcher";
import { XmasCupPopupWatcher } from "@/components/xmasCupPopup/XmasCupPopupWatcher";
import { ActivityRecapWatcher } from "@/components/recap/ActivityRecapWatcher";
import { NightJournalWatcher } from "@/components/nightJournal/NightJournalWatcher";
import { isNightJournalEnabled } from "@/lib/nightJournal/flag";
import { ThemeSync } from "@/components/theme/ThemeSync";
import { PlayTour } from "@/components/tour/PlayTour";
import { getActiveCompetition } from "@/lib/cache/commonData";
import type { BackgroundTheme, ThemePreference } from "@/lib/theme/cookie";
import styles from "./layout.module.css";

// Zone joueur (T6a §3.1) : nav 5 onglets. Depuis le 18/11/2026 un INVITÉ
// (sans session) ouvre la même appli en lecture : coquille sans profil,
// pastilles ni popups, le compte n'étant demandé qu'au moment d'agir
// (AuthGateProvider). L'écriture reste refusée en base (RLS + auth.getUser()
// dans chaque Server Action). /home et /profile gardent leur propre garde
// (layouts dédiés) : le proxy les protège déjà en amont, ceci est la défense
// en profondeur côté composant serveur.
export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Pour le guide : étape bracket (NBA Cup) et points maximum du prono perso.
  // Lecture en cache (lib/cache/commonData.ts).
  const competitionType = (await getActiveCompetition(supabase).catch(() => null))?.type ?? null;

  const personalBets = await personalBetsEnabled();

  if (!user) {
    return (
      <div className={styles.shell}>
        <GuestPhotoTheme />
        <AuthGateProvider authenticated={false}>
          <UnsavedGuardProvider>
            <ToastProvider>
              <ValidatedDialogProvider>
                <PersonalBetsProvider enabled={personalBets}>
                <main className={styles.content}>{children}</main>
                <GuestTabBar />
                {/* Seule popup de l'invité : « Remplis ton bracket NBA Cup ». */}
                <NbaCupPopupWatcher />
                {/* Christmas Cup (chantier du 14/12/2026), visiteurs compris. */}
                <XmasCupPopupWatcher />
                <AnnouncementPopupWatcher />
                {/* Visite guidée de /play (components/tour), aussi pour l'invité. */}
                <PlayTour isGuest competitionType={competitionType} />
              </PersonalBetsProvider>
              </ValidatedDialogProvider>
            </ToastProvider>
          </UnsavedGuardProvider>
        </AuthGateProvider>
      </div>
    );
  }

  // Compte en attente (arrivé par Google sans pseudo, ou lien pas encore cliqué) :
  // les règles de lecture ne le reconnaissent pas encore, on le renvoie finir
  // son inscription plutôt que d'afficher des écrans vides.
  const { data: profile } = await getServiceClient()
    .from("users")
    .select("status, age_confirmed_at, theme_preference, background_theme")
    .eq("id", user.id)
    .maybeSingle<{
      status: string;
      age_confirmed_at: string | null;
      theme_preference: ThemePreference;
      background_theme: BackgroundTheme;
    }>();
  if (profile?.status === "PENDING") {
    redirect(profile.age_confirmed_at === null ? "/choisir-pseudo" : "/login");
  }

  // Dernière ouverture (admin : « activé », « inactif »), après la réponse.
  after(() => touchLastSeen(user.id));

  // Pastilles TabBar (18/09/2026, demandé par l'utilisateur) : lues UNE FOIS
  // à l'entrée dans la zone (app), pas à chaque navigation cliente (les
  // layouts partagés ne sont pas refetch sur une navigation entre pages
  // sœurs) — rafraîchies au rechargement complet et après toute action
  // serveur qui revalide "/home" ou "/play" (déjà le cas des mutations de
  // paris/pronos/bracket).
  // Même lecture unique pour les paris validés par un admin depuis la
  // dernière visite (popup « Pari validé », ValidatedBetsWatcher).
  const [navBadges, adminValidatedBets] = await Promise.all([getNavBadgeData(), getRecentAdminValidatedBets()]);

  const nightJournalEnabled = isNightJournalEnabled();

  return (
    <div className={styles.shell}>
      <AuthGateProvider authenticated>
      <UnsavedGuardProvider>
        <ToastProvider>
          <ValidatedDialogProvider>
                <PersonalBetsProvider enabled={personalBets}>
            <main className={styles.content}>{children}</main>
            <TabBar navBadges={navBadges} />
            {/* Marque l'abonnement push de cet appareil comme encore vivant. */}
            <PushHeartbeat />
            {/* Thème lu ici (même requête que le statut) depuis que le layout
                racine ne lit plus la session -- voir lib/theme/cookie.ts. */}
            <ThemeSync
              theme={profile?.theme_preference ?? "DARK"}
              background={profile?.background_theme ?? "MURAL"}
            />
            <ValidatedBetsWatcher bets={adminValidatedBets} />
            {/* Ordre des popups : « Pari validé », guide d'arrivée, NBA Cup,
                annonce de l'admin, popup hebdo (lot 5), récap, puis badges. Chaque watcher charge
                ses données lui-même après l'affichage, pour ne pas ralentir
                la coquille. */}
            <WeeklyPopupProvider journalEnabled={nightJournalEnabled}>
              {/* Le Journal de la nuit passe en premier (désactivé par défaut, Lot 2). */}
              <NightJournalWatcher enabled={nightJournalEnabled} />
              {/* « Remplis ton bracket NBA Cup » (chantier du 28/11/2026). */}
              <NbaCupPopupWatcher />
              {/* « Christmas Cup » (chantier du 14/12/2026). */}
              <XmasCupPopupWatcher />
              <AnnouncementPopupWatcher />
              {/* Annonce rédigée dans /admin/notifications. */}
              <AdminPopupWatcher />
              <WeeklyPopupWatcher />
              {/* Récap des résultats tombés depuis la dernière visite. */}
              <ActivityRecapWatcher />
              {/* Popup « nouveau badge » (p3-9). */}
              <NewBadgesWatcher />
            {/* Guide d'arrivée : notifications + raccourci écran d'accueil. */}
            <OnboardingGuide />
            </WeeklyPopupProvider>
            {/* Visite guidée de /play (components/tour). Passe après le bandeau
                cookies ; les popups ci-dessus attendent la visite suivante. */}
            <PlayTour isGuest={false} competitionType={competitionType} />
          </PersonalBetsProvider>
              </ValidatedDialogProvider>
        </ToastProvider>
      </UnsavedGuardProvider>
      </AuthGateProvider>
    </div>
  );
}
