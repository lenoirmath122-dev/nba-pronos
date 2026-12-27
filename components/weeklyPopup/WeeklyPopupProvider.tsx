"use client";

import { createContext, useContext, useState, useSyncExternalStore } from "react";
import { isTourHoldingPopups, subscribeTourStorage } from "@/lib/tour/state";

// État « la popup hebdo occupe l'écran » (lot 5, PR 5), lu par
// NewBadgesWatcher pour passer APRÈS elle (ordre : « Pari validé », popup
// hebdo, badges). Vrai dès le montage et pendant le chargement : sans cela, si
// les badges répondent avant la popup hebdo, leur popup s'afficherait puis
// serait masquée (scintillement). Le watcher le repasse à faux dès qu'il sait
// qu'il n'y a rien à montrer, ou à la fermeture.

const OpenContext = createContext(false);
const SetOpenContext = createContext<(open: boolean) => void>(() => {});
// Même mécanique pour la popup « depuis ta dernière visite » (récap), qui
// passe juste après la popup hebdo et avant les badges.
const RecapOpenContext = createContext(false);
const SetRecapOpenContext = createContext<(open: boolean) => void>(() => {});
// Popup NBA Cup (chantier du 28/11/2026) : passe AVANT la popup hebdo, et
// APRÈS le guide d'arrivée (choix de l'utilisateur pour un compte neuf).
// Mêmes conventions : vrai dès le montage, repassé à faux quand il n'y a rien
// à montrer ou à la fermeture. Hors provider (invité, accueil public), les
// valeurs par défaut (faux, setter vide) laissent la popup NBA Cup seule.
const NbaCupOpenContext = createContext(false);
const SetNbaCupOpenContext = createContext<(open: boolean) => void>(() => {});
// Popup Christmas Cup (chantier du 14/12/2026) : même place que la NBA Cup
// (les deux ne s'affichent jamais ensemble : types de compétition différents).
const XmasCupOpenContext = createContext(false);
// Popup d'annonce d'une compétition créée dans l'admin : même place encore.
const AnnouncementOpenContext = createContext(false);
const SetAnnouncementOpenContext = createContext<(open: boolean) => void>(() => {});
const SetXmasCupOpenContext = createContext<(open: boolean) => void>(() => {});
// Annonce libre de l'admin (chantier du 24/12/2026) : après les popups Cup,
// avant la popup hebdo, le récap et les badges. Mêmes conventions.
const AdminPopupOpenContext = createContext(false);
const SetAdminPopupOpenContext = createContext<(open: boolean) => void>(() => {});
// Journal de la nuit (chantier du 18/12/2026) : passe EN PREMIER parmi les popups
// éditoriales (avant NBA/Xmas Cup, hebdo, récap, badges). Phase :
// « pending » (chargement ou en attente d'un autre dialogue), « showing »,
// « closed » (vu pendant cette session), « none » (rien à montrer). Tant qu'il
// est « pending » ou « showing », les autres attendent ; une fois « showing »
// ou « closed », la popup « depuis ta dernière visite » ne s'affiche plus
// (décision de Mathieu : le Journal la remplace).
export type NightJournalPhase = "pending" | "showing" | "closed" | "none";
const JournalPhaseContext = createContext<NightJournalPhase>("none");
const SetJournalPhaseContext = createContext<(phase: NightJournalPhase) => void>(() => {});
const OnboardingOpenContext = createContext(false);
const SetOnboardingOpenContext = createContext<(open: boolean) => void>(() => {});

export function WeeklyPopupProvider({ children, journalEnabled = false }: { children: React.ReactNode; journalEnabled?: boolean }) {
  // Désactivé : « none » d'emblée, sans quoi les autres popups attendraient un watcher qui ne répond jamais.
  const [journalPhase, setJournalPhase] = useState<NightJournalPhase>(journalEnabled ? "pending" : "none");
  const journalBusy = journalPhase === "pending" || journalPhase === "showing";
  const [open, setOpen] = useState(true);
  const [recapOpen, setRecapOpen] = useState(true);
  const [nbaCupOpen, setNbaCupOpen] = useState(true);
  const [xmasCupOpen, setXmasCupOpen] = useState(true);
  const [announcementOpen, setAnnouncementOpen] = useState(true);
  const [onboardingOpen, setOnboardingOpen] = useState(true);
  const [adminPopupOpen, setAdminPopupOpen] = useState(true);
  return (
    <SetAnnouncementOpenContext.Provider value={setAnnouncementOpen}>
    <AnnouncementOpenContext.Provider value={announcementOpen}>
    <SetAdminPopupOpenContext.Provider value={setAdminPopupOpen}>
    <AdminPopupOpenContext.Provider value={adminPopupOpen}>
    <SetJournalPhaseContext.Provider value={setJournalPhase}>
    <JournalPhaseContext.Provider value={journalPhase}>
    <SetOnboardingOpenContext.Provider value={setOnboardingOpen}>
      <OnboardingOpenContext.Provider value={onboardingOpen}>
        <SetXmasCupOpenContext.Provider value={setXmasCupOpen}>
        <XmasCupOpenContext.Provider value={xmasCupOpen}>
        <SetNbaCupOpenContext.Provider value={setNbaCupOpen}>
          <NbaCupOpenContext.Provider value={nbaCupOpen}>
            <SetOpenContext.Provider value={setOpen}>
              {/* Récap et badges lisent ce drapeau : ils attendent donc aussi les popups Cup et l'annonce. */}
              <OpenContext.Provider value={open || nbaCupOpen || xmasCupOpen || announcementOpen || journalBusy || adminPopupOpen}>
                <SetRecapOpenContext.Provider value={setRecapOpen}>
                  <RecapOpenContext.Provider value={recapOpen}>{children}</RecapOpenContext.Provider>
                </SetRecapOpenContext.Provider>
              </OpenContext.Provider>
            </SetOpenContext.Provider>
          </NbaCupOpenContext.Provider>
        </SetNbaCupOpenContext.Provider>
        </XmasCupOpenContext.Provider>
        </SetXmasCupOpenContext.Provider>
      </OnboardingOpenContext.Provider>
    </SetOnboardingOpenContext.Provider>
    </JournalPhaseContext.Provider>
    </SetJournalPhaseContext.Provider>
    </AdminPopupOpenContext.Provider>
    </SetAdminPopupOpenContext.Provider>
    </AnnouncementOpenContext.Provider>
    </SetAnnouncementOpenContext.Provider>
  );
}

export function useIsWeeklyPopupOpen(): boolean {
  return useContext(OpenContext);
}

export function useSetWeeklyPopupOpen(): (open: boolean) => void {
  return useContext(SetOpenContext);
}

export function useIsRecapOpen(): boolean {
  return useContext(RecapOpenContext);
}

export function useSetRecapOpen(): (open: boolean) => void {
  return useContext(SetRecapOpenContext);
}

/** Popup NBA Cup à l'écran (ou pas encore résolue) : la popup hebdo attend. */
export function useIsNbaCupPopupOpen(): boolean {
  return useContext(NbaCupOpenContext);
}

export function useSetNbaCupPopupOpen(): (open: boolean) => void {
  return useContext(SetNbaCupOpenContext);
}

/** Popup Christmas Cup à l'écran (ou pas encore résolue) : la popup hebdo attend. */
export function useIsXmasCupPopupOpen(): boolean {
  return useContext(XmasCupOpenContext);
}

export function useSetXmasCupPopupOpen(): (open: boolean) => void {
  return useContext(SetXmasCupOpenContext);
}

/** Popup d'annonce à l'écran (ou pas encore résolue) : la popup hebdo attend. */
export function useIsAnnouncementPopupOpen(): boolean {
  return useContext(AnnouncementOpenContext);
}

export function useSetAnnouncementPopupOpen(): (open: boolean) => void {
  return useContext(SetAnnouncementOpenContext);
}

/** Guide d'arrivée à l'écran (ou pas encore résolu) : la popup NBA Cup attend. */
export function useIsOnboardingGuideOpen(): boolean {
  return useContext(OnboardingOpenContext);
}

export function useSetOnboardingGuideOpen(): (open: boolean) => void {
  return useContext(SetOnboardingOpenContext);
}

/**
 * Visite guidée de /play (components/tour) pas encore finie ni passée : elle
 * passe AVANT tout le reste (guide d'arrivée, NBA Cup, hebdo, récap, badges),
 * et tout le reste attend la visite suivante (une fenêtre à la fois).
 * Lu dans le stockage de l'appareil, pas dans un contexte : marche aussi hors
 * provider (invités). Vrai côté serveur et à l'hydratation, comme les autres
 * états « occupé », pour qu'aucune popup ne s'affiche puis disparaisse.
 */
export function useIsGuidedTourOpen(): boolean {
  return useSyncExternalStore(subscribeTourStorage, isTourHoldingPopups, () => true);
}

/** Annonce de l'admin à l'écran (ou pas encore résolue) : la popup hebdo attend. */
export function useIsAdminPopupOpen(): boolean {
  return useContext(AdminPopupOpenContext);
}

export function useSetAdminPopupOpen(): (open: boolean) => void {
  return useContext(SetAdminPopupOpenContext);
}

/** Journal affiché ou en attente : toutes les autres popups éditoriales patientent. */
export function useIsNightJournalBusy(): boolean {
  const phase = useContext(JournalPhaseContext);
  return phase === "pending" || phase === "showing";
}

/** Journal montré (ou en cours) pendant cette session : pas de récap « depuis ta dernière visite ». */
export function useIsRecapReplacedByJournal(): boolean {
  const phase = useContext(JournalPhaseContext);
  return phase === "pending" || phase === "showing" || phase === "closed";
}

export function useSetNightJournalPhase(): (phase: NightJournalPhase) => void {
  return useContext(SetJournalPhaseContext);
}
