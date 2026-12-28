import Link from "next/link";
import styles from "./SegmentedTabs.module.css";

// Onglets à deux choix (Jouer, Classement). État dans l'URL : la page dit
// lequel est actif, composant SERVEUR.

export type SegmentedTab = { href: string; label: string; active: boolean; tourTarget?: string };

type SegmentedTabsProps = {
  label: string;
  tabs: SegmentedTab[];
  /** La page n'a pas de marges latérales : les onglets posent les leurs. */
  inset?: boolean;
};

export function SegmentedTabs({ label, tabs, inset }: SegmentedTabsProps) {
  return (
    <nav className={inset ? `${styles.tabs} ${styles.inset}` : styles.tabs} aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          data-tour={tab.tourTarget}
          className={tab.active ? `${styles.tab} ${styles.tabActive}` : styles.tab}
          aria-current={tab.active ? "page" : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
