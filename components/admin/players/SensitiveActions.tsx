import { setPlayerRoleFormAction, setPlayerStatusFormAction } from "@/lib/actions/admin-players";
import type { PlayerRow } from "@/lib/queries/admin-players";
import styles from "./Players.module.css";

// Rôle et activation (SPEC_ECRAN_ADMIN_PLAYERS_V0_1 §2) : reflète EXACTEMENT
// ce que le trigger DB autorise. Formulaires natifs indépendants.

export function SensitiveActions({ player, error }: { player: PlayerRow; error?: string }) {
  const targetRole = player.role === "ADMIN" ? "PLAYER" : "ADMIN";
  const roleActionLabel = player.role === "ADMIN" ? "Rétrograder joueur" : "Promouvoir admin";
  const targetStatus = player.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
  const statusActionLabel = player.status === "ACTIVE" ? "Désactiver" : "Réactiver";

  const roleDisabled = player.role === "ADMIN" && (player.isSelf || player.isLastActiveAdmin);
  const statusDisabled = player.role === "ADMIN" && player.status === "ACTIVE" && player.isLastActiveAdmin;
  const roleDisabledReason = !roleDisabled ? null : player.isSelf ? "Toi-même" : "Dernier admin actif";

  return (
    <section className={styles.card}>
      <h2 className={styles.subtitle}>Actions sensibles</h2>
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.chips}>
        <form action={setPlayerRoleFormAction}>
          <input type="hidden" name="userId" value={player.userId} />
          <input type="hidden" name="role" value={targetRole} />
          <button type="submit" className={styles.button} disabled={roleDisabled}>
            {roleDisabledReason ? `${roleActionLabel} (${roleDisabledReason})` : roleActionLabel}
          </button>
        </form>
        <form action={setPlayerStatusFormAction}>
          <input type="hidden" name="userId" value={player.userId} />
          <input type="hidden" name="status" value={targetStatus} />
          <button type="submit" className={styles.button} disabled={statusDisabled}>
            {statusDisabled ? `${statusActionLabel} (Dernier admin actif)` : statusActionLabel}
          </button>
        </form>
      </div>
    </section>
  );
}
