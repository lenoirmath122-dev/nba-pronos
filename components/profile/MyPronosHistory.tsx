import Link from "next/link";
import { MY_PRONOS_MAX, MY_PRONOS_PAGE, groupPronosByDay, isWinnerRight, type MyProno } from "@/lib/history/myPronos";
import profileStyles from "./profileShared.module.css";
import styles from "./MyPronosHistory.module.css";

const points = (n: number) => `${n} pt${n > 1 ? "s" : ""}`;

export function MyPronosHistory({ pronos, hasMore, shown }: { pronos: MyProno[]; hasMore: boolean; shown: number }) {
  return (
    <section className={`${profileStyles.section} glass-card`} aria-label="Historique de mes pronos">
      <Link href="/profile?tab=stats&section=paris" className={profileStyles.helpLink}>
        Voir mes pronos perso
      </Link>
      {pronos.length === 0 ? (
        <p className={profileStyles.fieldLabel}>Aucun prono sur un match terminé pour l&rsquo;instant.</p>
      ) : (
        groupPronosByDay(pronos).map((day) => (
          <div key={day.key} className={styles.day}>
            <h2 className={styles.dayTitle}>
              <span className={styles.dayLabel}>{day.label}</span>
              {day.total !== null && <span>{points(day.total)}</span>}
              <span className={styles.competition}>{day.pronos[0].competitionName}</span>
            </h2>
            <ul className={styles.list}>
              {day.pronos.map((p) => {
                const right = isWinnerRight(p);
                const realMargin = p.homeScore !== null && p.awayScore !== null ? Math.abs(p.homeScore - p.awayScore) : null;
                return (
                  <li key={p.matchId} className={styles.item}>
                    <p className={styles.match}>
                      {p.home} {p.homeScore ?? "–"} – {p.awayScore ?? "–"} {p.away}
                    </p>
                    <p className={styles.mine}>
                      Ton prono : {p.predictedWinner} de {p.predictedMargin}
                      {realMargin !== null && ` (écart réel : ${realMargin})`}
                    </p>
                    <p className={styles.verdict}>
                      {right !== null && (
                        <span className={right ? styles.right : styles.wrong}>{right ? "Bon vainqueur" : "Raté"}</span>
                      )}
                      <span>{p.points === null ? "Points à venir" : points(p.points)}</span>
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
      {hasMore && shown < MY_PRONOS_MAX && (
        <Link href={`/profile?tab=historique&n=${shown + MY_PRONOS_PAGE}`} replace scroll={false} className={profileStyles.helpLink}>
          Voir plus
        </Link>
      )}
    </section>
  );
}
