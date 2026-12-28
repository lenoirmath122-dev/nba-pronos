"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import styles from "./SubPageHeader.module.css";

const noSubscribe = () => () => {};

// Retour des pages Règles et légales, qui n'ont pas d'en-tête de sous-page :
// revient à la page précédente. Absent si la page est la première de l'onglet.
export function BackButton() {
  const router = useRouter();
  const canGoBack = useSyncExternalStore(
    noSubscribe,
    () => window.history.length > 1,
    () => false,
  );
  if (!canGoBack) return null;
  return (
    <button type="button" className={styles.back} aria-label="Retour" onClick={() => router.back()}>
      <span aria-hidden="true">‹</span>
    </button>
  );
}
