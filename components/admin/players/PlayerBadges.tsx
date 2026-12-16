import { hasOpened, isActivated, matchesFilter } from "@/lib/admin/playerFilters";
import type { PlayerRow } from "@/lib/queries/admin-players";
import styles from "./Players.module.css";

export function PlayerBadges({ player, nowMs }: { player: PlayerRow; nowMs: number }) {
  return (
    <span className={styles.badges}>
      {player.role === "ADMIN" && <span className={styles.badge}>Admin</span>}
      {player.isTest && <span className={styles.badge}>Test</span>}
      {player.status === "DISABLED" && <span className={styles.badgeOff}>Désactivé</span>}
      {player.status === "PENDING" && <span className={styles.badgeOff}>En attente</span>}
      {matchesFilter(player, "new7d", nowMs) && <span className={styles.badge}>Nouveau</span>}
      {isActivated(player) && <span className={styles.badgeOn}>Activé</span>}
      {!hasOpened(player) && <span className={styles.badgeOff}>Jamais ouvert</span>}
      <span className={player.pushDevices > 0 ? styles.badgeOn : styles.badgeOff}>
        {player.pushDevices > 0 ? `Notifs · ${player.pushDevices}` : "Sans notifs"}
      </span>
    </span>
  );
}
