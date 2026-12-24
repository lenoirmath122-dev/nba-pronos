"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PROFILE_TABS } from "@/lib/nav/profileTabs";
import styles from "./ProfileTabsNav.module.css";

// Barre d'onglets de « Mon profil » (Lot 3a). Liens simples (`?tab=`). Les
// libellés restent entiers : à 320 px la barre défile, l'onglet actif recentré.
type TabsNavProps = {
  active: string;
  /** Onglets affichés ; par défaut ceux de « Mon profil ». */
  tabs?: readonly { key: string; label: string }[];
  /** Début de l'URL d'un onglet, la clé s'ajoute au bout. */
  basePath?: string;
};

export function ProfileTabsNav({ active, tabs = PROFILE_TABS, basePath = "/profile?tab=" }: TabsNavProps) {
  const activeRef = useRef<HTMLAnchorElement>(null);
  // Onglet touché, souligné sans attendre la nouvelle page.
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

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [active]);

  const loading = pressed?.from === active && pressed.to !== active;

  return (
    <>
    <nav className={styles.tabs} aria-label="Sections du profil">
      {tabs.map((t) => (
        <Link
          key={t.key}
          ref={t.key === active ? activeRef : undefined}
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
    {/* Attente visible dès le toucher : la page arrive quelques instants après. */}
    <p className={styles.loading} role="status">
      {loading ? "Chargement…" : ""}
    </p>
    </>
  );
}
