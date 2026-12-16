import { getPlayers } from "@/lib/queries/admin-players";
import { PlayersBrowser } from "@/components/admin/players/PlayersBrowser";
import styles from "./page.module.css";

// Gestion des joueurs (SPEC_ECRAN_ADMIN_PLAYERS_V0_1, puis
// CHANTIER_REFONTE_ADMIN lot 4). Les actions sensibles sont sur la fiche.

export default async function AdminPlayersPage() {
  const players = await getPlayers();

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Gestion des joueurs</h1>
      {/* eslint-disable-next-line react-hooks/purity -- composant serveur, rendu une fois par requête */}
      <PlayersBrowser players={players} nowMs={Date.now()} />
    </div>
  );
}
