"use client";

import Link from "next/link";
import styles from "./Announcement.module.css";

/** Contenu de la popup d'annonce, aussi utilisé comme aperçu dans l'admin.
 *  Les textes saisis sont rendus comme du texte simple (React les échappe). */
export function AnnouncementCard({
  title,
  body,
  button,
  href,
  countdown,
  onFollow,
  onLater,
  onNever,
}: {
  title: string;
  body: string;
  button: string;
  /** Absent dans l'aperçu : le bouton ne mène nulle part. */
  href?: string;
  countdown?: string;
  onFollow?: () => void;
  onLater?: () => void;
  onNever?: () => void;
}) {
  return (
    <div className={styles.card}>
      <p className={styles.title}>{title}</p>
      {countdown && (
        <p className={styles.countdown}>
          Fermeture dans <strong>{countdown}</strong>
        </p>
      )}
      <p className={styles.body}>{body}</p>
      <div className={styles.actions}>
        {href ? (
          <Link href={href} className={styles.primary} onClick={onFollow}>
            {button}
          </Link>
        ) : (
          <span className={styles.primary}>{button}</span>
        )}
        {onLater ? (
          <button type="button" className={styles.secondary} onClick={onLater}>
            Me rappeler plus tard
          </button>
        ) : (
          <span className={styles.secondary}>Me rappeler plus tard</span>
        )}
        {onNever ? (
          <button type="button" className={styles.tertiary} onClick={onNever}>
            Ne plus afficher
          </button>
        ) : (
          <span className={styles.tertiary}>Ne plus afficher</span>
        )}
      </div>
    </div>
  );
}
