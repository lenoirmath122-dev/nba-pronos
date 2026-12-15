"use client";

import { openConsentSettings } from "@/lib/consent/consent";
import styles from "./ConsentBanner.module.css";

/** « Gérer les cookies » : rouvre le bandeau pour changer ou retirer son choix. */
export function ConsentSettingsLink({ className }: { className?: string }) {
  return (
    <button type="button" className={`${styles.settingsLink} ${className ?? ""}`} onClick={openConsentSettings}>
      Gérer les cookies
    </button>
  );
}
