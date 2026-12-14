"use server";

import { getXmasCupPopupState } from "@/lib/queries/xmasCupPopup";
import type { XmasCupPopupState } from "@/lib/xmasCupPopup/eligibility";

// Lue par XmasCupPopupWatcher après le montage (même cycle que la popup NBA
// Cup). Lecture seule ; la session (ou son absence) est relue côté serveur.
export async function getMyXmasCupPopup(): Promise<XmasCupPopupState | null> {
  try {
    return await getXmasCupPopupState();
  } catch {
    return null;
  }
}
