"use client";

import { useState } from "react";
import { CopyEmailButton } from "../CopyEmailButton";
import styles from "./Players.module.css";

// E-mail masqué par défaut (l'écran se consulte sur téléphone, parfois à côté
// de quelqu'un), révélé au toucher.
export function EmailReveal({ email }: { email: string | null }) {
  const [shown, setShown] = useState(false);

  if (!email) return <span className={styles.meta}>Pas d&apos;e-mail</span>;
  if (!shown) {
    return (
      <button type="button" className={styles.button} onClick={() => setShown(true)}>
        Afficher l&apos;e-mail
      </button>
    );
  }
  return (
    <span className={styles.emailLine}>
      <span className={styles.email}>{email}</span>
      <CopyEmailButton email={email} className={styles.button} />
    </span>
  );
}
