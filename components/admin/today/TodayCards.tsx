import Link from "next/link";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import type { TodayMatch, TodaySignups } from "@/lib/queries/admin-today";
import { TestNotificationButton } from "./TestNotificationButton";
import styles from "./Today.module.css";

// Bande d'état et 4 cartes « Aujourd'hui » de l'accueil admin.

export type TodayLevel = "ok" | "warn" | "bad";

const LEVEL_LABEL: Record<TodayLevel, string> = {
  ok: "Rien à faire pour le moment",
  warn: "Des décisions t'attendent",
  bad: "Un problème système est à regarder",
};

type TodayCardsProps = {
  level: TodayLevel;
  pendingTotal: number;
  oldestPendingAt: string | null;
  todoHref: string;
  match: TodayMatch | null;
  signups: TodaySignups;
  healthIssues: string[];
};

export function TodayCards({
  level,
  pendingTotal,
  oldestPendingAt,
  todoHref,
  match,
  signups,
  healthIssues,
}: TodayCardsProps) {
  return (
    <>
      <p className={`${styles.band} ${styles[level]}`} role="status">
        {LEVEL_LABEL[level]}
      </p>

      <section className={styles.card} aria-labelledby="today-todo">
        <h2 id="today-todo" className={styles.cardTitle}>
          À traiter
        </h2>
        {pendingTotal > 0 ? (
          <>
            <p className={styles.figure}>{pendingTotal}</p>
            {oldestPendingAt && <p className={styles.meta}>La plus ancienne : {parisDateTimeLabel(oldestPendingAt)}</p>}
            <Link href={todoHref} className={styles.primaryButton}>
              Traiter
            </Link>
          </>
        ) : (
          <p className={styles.meta}>Tout est à jour.</p>
        )}
      </section>

      <section className={styles.card} aria-labelledby="today-match">
        <h2 id="today-match" className={styles.cardTitle}>
          Prochain match
        </h2>
        {match ? (
          <>
            <p className={styles.strong}>
              {match.label} · {parisDateTimeLabel(match.scheduledAt)}
            </p>
            <dl className={styles.stats}>
              <div>
                <dt>Prono de match</dt>
                <dd>
                  {match.participation.predictors}/{match.eligible}
                </dd>
              </div>
              <div>
                <dt>Paris perso</dt>
                <dd>
                  {match.participation.bettors}/{match.eligible}
                  <small>
                    {match.participation.bets} {match.participation.bets > 1 ? "paris" : "pari"}
                  </small>
                </dd>
              </div>
            </dl>
            <Link href="/admin/missing" className={styles.textLink}>
              Voir les absents ›
            </Link>
          </>
        ) : (
          <p className={styles.meta}>Aucun match programmé.</p>
        )}
      </section>

      <section className={styles.card} aria-labelledby="today-signups">
        <h2 id="today-signups" className={styles.cardTitle}>
          Inscrits
        </h2>
        <dl className={styles.stats}>
          <div>
            <dt>24 h</dt>
            <dd>{signups.last24h}</dd>
          </div>
          <div>
            <dt>7 jours</dt>
            <dd>{signups.last7d}</dd>
          </div>
        </dl>
        <ul className={styles.rows}>
          {signups.latest.map((player) => (
            <li key={player.userId}>
              <Link href={`/admin/players/${player.userId}`}>{player.pseudo}</Link>
              <span className={styles.meta}>{player.hasPush ? "notifs oui" : "notifs non"}</span>
            </li>
          ))}
        </ul>
        <Link href="/admin/stats">Toutes les statistiques →</Link>
      </section>

      <section className={styles.card} aria-labelledby="today-health">
        <h2 id="today-health" className={styles.cardTitle}>
          Santé
        </h2>
        {healthIssues.length === 0 ? (
          <p className={styles.healthOk}>Synchros, quota et dépense IA : tout va bien.</p>
        ) : (
          <>
            <ul className={styles.issues}>
              {healthIssues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
            <Link href="/admin/sync-logs" className={styles.textLink}>
              Voir les logs de synchro ›
            </Link>
          </>
        )}
      </section>

      <TestNotificationButton />
    </>
  );
}
