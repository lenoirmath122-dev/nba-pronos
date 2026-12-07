"use client";

import { useLinkStatus } from "next/link";
import styles from "./LinkPending.module.css";

// À placer DANS un <Link> sans préchargement (prefetch={false}) : le texte du
// lien pulse pendant que la page suivante se charge, pour confirmer le clic
// (perf ressentie, 07/12/2026). Délai de 100 ms dans le CSS : rien ne
// clignote si la navigation est rapide. Aucun décalage de mise en page.
export function LinkPending({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? styles.pending : undefined}>{children}</span>;
}
