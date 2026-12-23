"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "./ProfileTabsNav.module.css";

// Barre d'onglets de « Mon profil » (Lot 3a). Liens simples (`?tab=`). Les
// libellés restent entiers : à 320 px la barre défile, l'onglet actif recentré.
export const PROFILE_TABS = [
  { key: "stats", label: "Stats" },
  { key: "badges", label: "Badges" },
  { key: "historique", label: "Historique" },
  { key: "palmares", label: "Palmarès" },
  { key: "ligues", label: "Ligues" },
] as const;

export type ProfileTab = (typeof PROFILE_TABS)[number]["key"];

export function parseProfileTab(value: string | undefined): ProfileTab {
  return PROFILE_TABS.find((t) => t.key === value)?.key ?? "stats";
}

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
  const shown = pressed?.from === active ? pressed.to : active;

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [active]);

  return (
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
  );
}
