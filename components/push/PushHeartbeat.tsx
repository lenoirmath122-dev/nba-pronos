"use client";

import { useEffect } from "react";
import { touchCurrentSubscription } from "@/lib/push/client";

// Sans rendu : à l'ouverture de l'app, signale que l'abonnement push de cet
// appareil est toujours vivant (chantier NOTIFS_ADMIN). Un échec est sans effet.
export function PushHeartbeat() {
  useEffect(() => {
    touchCurrentSubscription().catch(() => {});
  }, []);
  return null;
}
