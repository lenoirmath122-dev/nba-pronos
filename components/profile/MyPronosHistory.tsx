import Link from "next/link";
import {
  MY_PRONOS_MAX,
  MY_PRONOS_PAGE,
  groupPronosByDay,
  isWinnerRight,
  type MyCompetitionBonus,
  type MyProno,
  type MyPronoDay,
} from "@/lib/history/myPronos";
import profileStyles from "./profileShared.module.css";
import styles from "./MyPronosHistory.module.css";

const points = (n: number) => `${n} pt${n > 1 ? "s" : ""}`;

/** « 40 pts : 25 matchs, 15 pronos perso » ; le détail seulement s'il y en a un. */
function dayTotal(day: MyPronoDay): string {
  const total = points(day.total ?? 0);
  if (!day.hasResolvedBonus && day.extras.length === 0) return total;
  const parts = [`${day.matchPoints} matchs`];
  if (day.hasResolvedBonus) parts.push(`${day.bonusPoints} pronos perso`);
  for (const extra of day.extras) parts.push(`${extra.points} ${extra.label}`);
  return `${total} : ${parts.join(", ")}`;
}

function bonusLabel(bonus: { points: number | null }): string {
  if (bonus.points === null) return "Prono perso : en attente";
  return bonus.points > 0 ? `Prono perso gagné : +${points(bonus.points)}` : "Prono perso raté : 0 pt";
}

type Props = { pronos: MyProno[]; hasMore: boolean; shown: number; competitionBonuses?: MyCompetitionBonus[] };

export function MyPronosHistory({ pronos, hasMore, shown, competitionBonuses }: Props) {
  return (
    <section className={`${profileStyles.section} glass-card`} aria-label="Historique de mes pronos">
      <Link href="/profile?tab=stats&section=paris#liste-pronos-perso" className={profileStyles.helpLink}>
        Voir mes pronos perso
      </Link>
      {pronos.length === 0 ? (
        <p className={profileStyles.fieldLabel}>Aucun prono sur un match terminé pour l&rsquo;instant.</p>
      ) : (
        groupPronosByDay(pronos, competitionBonuses).map((day) => (
          <div key={day.key} className={styles.day}>
            <h2 className={styles.dayTitle}>
              <span className={styles.dayLabel}>{day.label}</span>
              {day.total !== null && <span className={styles.total}>{dayTotal(day)}</span>}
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
                      {p.predictedWinner === null ? (
                        "Pas de prono sur le score."
                      ) : (
                        <>
                          Ton prono : {p.predictedWinner} de {p.predictedMargin}
                          {realMargin !== null && ` (écart réel : ${realMargin})`}
                        </>
                      )}
                    </p>
                    {p.predictedWinner !== null && (
                      <p className={styles.verdict}>
                        {right !== null && (
                          <span className={right ? styles.right : styles.wrong}>{right ? "Bon vainqueur" : "Raté"}</span>
                        )}
                        <span>{p.points === null ? "Points à venir" : points(p.points)}</span>
                      </p>
                    )}
                    {p.bonus?.map((bonus, i) => (
                      <p key={i} className={styles.mine}>
                        {bonusLabel(bonus)}
                      </p>
                    ))}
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
