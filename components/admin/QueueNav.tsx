import Link from "next/link";
import styles from "./QueueNav.module.css";

// Compteur « 1 / 4 » et « Passer » d'une file traitée une carte à la fois.

export function QueueNav({ index, total, nextHref }: { index: number; total: number; nextHref: string }) {
  return (
    <nav className={styles.nav} aria-label="Position dans la file">
      <span className={styles.count}>
        {index + 1} / {total}
      </span>
      {total > 1 && (
        <Link href={nextHref} className={styles.skip}>
          Passer →
        </Link>
      )}
    </nav>
  );
}
