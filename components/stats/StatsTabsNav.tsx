"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "./StatsTabsNav.module.css";

// Sous-onglets des Stats : ils passent à la ligne, tous visibles en entier.

export function StatsTabsNav({
  tabs,
  active,
  basePath,
}: {
  tabs: readonly { key: string; label: string }[];
  active: string;
  /** Début de l'URL d'une section, la clé s'ajoute au bout (ex. `/profile?tab=stats&section=`). */
  basePath: string;
}) {
  // Onglet touché, mis en avant sans attendre la nouvelle page.
  const [pressed, setPressed] = useState<{ from: string; to: string } | null>(null);
  // La page demandée est arrivée (ou on en est reparti) : l'appui est oublié,
  // sinon il reviendrait au retour sur l'onglet d'où il venait.
  const [seen, setSeen] = useState(active);
  if (seen !== active) {
    setSeen(active);
    setPressed(null);
  }
  // Page masquée puis réaffichée (retour arrière) : même oubli.
  useEffect(() => () => setPressed(null), []);
  const shown = pressed?.from === active ? pressed.to : active;

  return (
    <nav className={styles.tabs} aria-label="Sections des stats">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={`${basePath}${t.key}`}
          replace
          scroll={false}
          onClick={() => setPressed({ from: active, to: t.key })}
          className={t.key === shown ? styles.tabActive : styles.tab}
          aria-current={t.key === active ? "page" : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
