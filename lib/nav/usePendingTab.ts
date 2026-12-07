"use client";

import { useState } from "react";

// Onglet visé, surligné DÈS le clic (perf ressentie, 07/12/2026) : sans ça,
// l'onglet actif ne change qu'une fois la nouvelle page rendue côté serveur,
// et rien ne bouge à l'écran pendant ce temps. Le surlignage provisoire
// s'efface dès que le chemin change (arrivée sur la page, ou toute autre
// navigation). Partagé par TabBar et GuestTabBar.
export function usePendingTab(pathname: string) {
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [lastPathname, setLastPathname] = useState(pathname);
  if (lastPathname !== pathname) {
    setLastPathname(pathname);
    setPendingHref(null);
  }

  const isOnTab = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const isHighlighted = (href: string) => (pendingHref !== null ? pendingHref === href : isOnTab(href));
  const markPending = (href: string) => {
    if (pathname !== href) setPendingHref(href);
  };

  return { isOnTab, isHighlighted, markPending };
}
