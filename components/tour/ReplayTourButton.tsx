"use client";

import { useRouter } from "next/navigation";
import { resetTourProgress } from "@/lib/tour/state";
import styles from "./ReplayTourButton.module.css";

// « Revoir le guide » (page Règles et Profil > Aide) : remet la visite guidée
// à zéro sur cet appareil et ouvre /play, où elle repart de la première étape.
export function ReplayTourButton({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={className ? `${styles.button} ${className}` : styles.button}
      onClick={() => {
        resetTourProgress();
        router.push("/play");
      }}
    >
      Revoir le guide
    </button>
  );
}
