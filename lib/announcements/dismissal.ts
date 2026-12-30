// Masquage de la popup d'annonce, côté appareil seulement (comme les autres
// popups). Clés par compétition : la popup suivante s'affiche à nouveau.
import type { AnnouncementPopupState } from "./popup";

export const ANNOUNCEMENT_DISABLED_KEY = "announcement-popup:disabled";

export function announcementKeys(state: Pick<AnnouncementPopupState, "competitionId" | "audience">) {
  const base = `announcement-popup:${state.competitionId}:${state.audience}`;
  return { snooze: `${base}:snoozed-until`, closed: `${base}:closed`, never: `${base}:never` };
}
