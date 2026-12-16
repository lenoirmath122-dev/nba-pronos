import { closeLeagueFormAction } from "@/lib/actions/admin-leagues";
import type { AdminLeague } from "@/lib/queries/admin-leagues";
import styles from "./LeagueRow.module.css";
import hub from "./AdminHub.module.css";

// Une ligue de la rubrique Joueurs. Vide ou de test : fermeture en deux temps
// (aperçu déplié, puis confirmation).

export function LeagueRow({ league }: { league: AdminLeague }) {
  const count = league.members.length;
  return (
    <li className={styles.row}>
      <div className={hub.leagueRow}>
        <span>{league.name}</span>
        <span className={hub.leagueMemberCount}>
          {count > 1 ? `${count} membres` : `${count} membre`}
          {league.flag === "empty" && " · vide"}
          {league.flag === "test" && " · test"}
          {league.closed && " · fermée"}
        </span>
      </div>
      {league.flag && !league.closed && (
        <details>
          <summary className={styles.summary}>Fermer…</summary>
          <p className={hub.notice}>
            Membres : {count > 0 ? league.members.map((m) => m.pseudo).join(", ") : "aucun"}. Plus personne ne pourra
            rejoindre « {league.name} ». Rien n&apos;est supprimé.
          </p>
          <form action={closeLeagueFormAction}>
            <input type="hidden" name="leagueId" value={league.id} />
            <button type="submit" className={styles.confirm}>
              Confirmer la fermeture
            </button>
          </form>
        </details>
      )}
    </li>
  );
}
