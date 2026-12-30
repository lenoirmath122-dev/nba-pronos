"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { useIsValidatedDialogOpen } from "@/components/ui/ValidatedDialog";
import {
  useIsGuidedTourOpen,
  useIsNightJournalBusy,
  useIsOnboardingGuideOpen,
  useSetAnnouncementPopupOpen,
} from "@/components/weeklyPopup/WeeklyPopupProvider";
import { isTourBracketSeen } from "@/lib/tour/state";
import { getMyAnnouncementPopup } from "@/lib/actions/announcement-popup";
import { ANNOUNCEMENT_DISABLED_KEY, announcementKeys } from "@/lib/announcements/dismissal";
import type { AnnouncementPopupState } from "@/lib/announcements/popup";
import { formatTimeLeft, isNbaCupPopupHidden, nextParisMidnightMs } from "@/lib/nbaCupPopup/dismissal";
import { AnnouncementCard } from "./AnnouncementDialog";

// Popup d'annonce d'une compétition créée dans l'admin. Même place dans l'ordre
// que les popups NBA Cup et Christmas Cup, qui se taisent quand la compétition a
// ses propres annonces : une seule à la fois.

const INITIAL_DELAY_MS = 800;
const TICK_MS = 30_000;
const BRACKET_PATH = "/play/bracket";

function read(kind: "local" | "session", key: string): string | null {
  try {
    return window[`${kind}Storage`].getItem(key);
  } catch {
    return null;
  }
}

function write(kind: "local" | "session", key: string, value: string) {
  try {
    window[`${kind}Storage`].setItem(key, value);
  } catch {
    // Stockage indisponible : au pire la popup revient, sans gravité.
  }
}

export function AnnouncementPopupWatcher() {
  const [pending, setPending] = useState<AnnouncementPopupState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const validatedDialogOpen = useIsValidatedDialogOpen();
  const onboardingOpen = useIsOnboardingGuideOpen();
  const tourOpen = useIsGuidedTourOpen();
  const journalBusy = useIsNightJournalBusy();
  const setProviderOpen = useSetAnnouncementPopupOpen();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const check = useCallback(async () => {
    if (read("local", ANNOUNCEMENT_DISABLED_KEY) === "1") {
      setProviderOpen(false);
      return;
    }
    let result: AnnouncementPopupState | null = null;
    try {
      result = await getMyAnnouncementPopup();
    } catch {
      result = null;
    }
    const keys = result ? announcementKeys(result) : null;
    const hidden =
      !result ||
      !keys ||
      // Déjà sur l'écran visé, ou bracket déjà montré par la visite guidée.
      (result.bracket && (pathnameRef.current?.startsWith(BRACKET_PATH) || isTourBracketSeen())) ||
      isNbaCupPopupHidden({
        disabled: read("local", keys.never) === "1",
        snoozedUntil: read("local", keys.snooze),
        closedThisSession: read("session", keys.closed) === "1",
        nowMs: Date.now(),
      });
    if (hidden) {
      setProviderOpen(false);
      return;
    }
    setNowMs(Date.now());
    setPending(result);
  }, [setProviderOpen]);

  useEffect(() => {
    const initial = window.setTimeout(() => void check(), INITIAL_DELAY_MS);
    return () => window.clearTimeout(initial);
  }, [check]);

  useEffect(() => {
    if (!pending?.deadline) return;
    const id = window.setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, [pending]);

  const close = useCallback(
    (mode: "session" | "tomorrow" | "never") => {
      if (pending) {
        const keys = announcementKeys(pending);
        write("session", keys.closed, "1");
        if (mode === "tomorrow") write("local", keys.snooze, String(nextParisMidnightMs(Date.now())));
        if (mode === "never") write("local", keys.never, "1");
      }
      setPending(null);
      setProviderOpen(false);
    },
    [pending, setProviderOpen],
  );

  if (!pending || validatedDialogOpen || onboardingOpen || tourOpen || journalBusy) return null;
  const remainingMs = pending.deadline ? Date.parse(pending.deadline) - nowMs : null;
  if (remainingMs !== null && remainingMs <= 0) return null;

  return (
    <ModalDialog title={pending.title} hideTitle onClose={() => close("session")}>
      <AnnouncementCard
        title={pending.title}
        body={pending.body}
        button={pending.button}
        href={pending.href}
        countdown={remainingMs === null ? undefined : formatTimeLeft(remainingMs)}
        onFollow={() => close("session")}
        onLater={() => close("tomorrow")}
        onNever={() => close("never")}
      />
    </ModalDialog>
  );
}
