"use server";

import type { AnnouncementPopupState } from "@/lib/announcements/popup";
import { getAnnouncementPopupState } from "@/lib/queries/announcementPopup";

// Lue par AnnouncementPopupWatcher après le montage, comme les autres popups.
export async function getMyAnnouncementPopup(): Promise<AnnouncementPopupState | null> {
  try {
    return await getAnnouncementPopupState();
  } catch {
    return null;
  }
}
