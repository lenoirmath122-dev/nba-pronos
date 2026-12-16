import Link from "next/link";
import { parsePeriod, STATS_PERIODS } from "@/lib/admin/stats";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import { getAdminStats, type StatsMatch } from "@/lib/queries/admin-stats";
import styles from "./page.module.css";

// Statistiques (CHANTIER_REFONTE_ADMIN, lot 5) : chiffres bruts avec
// dénominateur, comptes de test et admins exclus.

const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export default async function AdminStatsPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const period = parsePeriod((await searchParams).p);
  // eslint-disable-next-line react-hooks/purity -- composant serveur, rendu une fois par requête
  const stats = await getAdminStats(period, Date.now());
  if (!stats) return null;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Statistiques</h1>

      <nav className={styles.periods} aria-label="Période">
        {STATS_PERIODS.map((p) => (
          <Link
            key={p.value}
            href={`/admin/stats?p=${p.value}`}
            className={styles.period}
            aria-current={p.value === period ? "page" : undefined}
          >
            {p.label}
          </Link>
        ))}
      </nav>

      <Card title="Joueurs">
        <dl className={styles.figures}>
          <Figure label="Inscrits sur la période" value={stats.signups} />
          <Figure label="Activés" value={`${stats.activated}/${stats.eligible}`} />
        </dl>
        <p className={styles.note}>Activé : notifications actives et appli ouverte.</p>
      </Card>

      <Card title="Paris perso créés">
        <dl className={styles.figures}>
          <Figure label="Validés par l'IA" value={stats.bets.auto} />
          <Figure label="Validés à la main" value={stats.bets.manual} />
          <Figure label="En attente" value={stats.bets.pending} />
        </dl>
        <p className={styles.note}>
          Dépense IA : {stats.ai.structuration.toFixed(2)} $ (paris), {stats.ai.popup.toFixed(2)} $ (popup).
        </p>
      </Card>

      <Card title="Entonnoir (visiteurs uniques)">
        <Table head={["Étape", "Visiteurs"]} rows={stats.funnel.map((s) => [s.label, s.visitors])} />
        <p className={styles.note}>Mesure par navigateur, sans lien avec un compte.</p>
      </Card>

      <Card title="Par jour">
        <Table head={["Jour", "Pronos", "Paris"]} rows={stats.perDay.map((d) => [dayLabel(d.day), d.pronos, d.bets])} />
      </Card>

      <Card title="Participation par match">
        <MatchTable matches={stats.matches} eligible={stats.eligible} />
      </Card>

      <Card title="Effet des rappels">
        <Table
          head={["Envoi", "Joueurs ayant pronostiqué", "Pronos"]}
          rows={stats.sends.map((s) => [
            `${parisDateTimeLabel(s.sentAt)} · ${s.label}`,
            `${s.players}/${s.recipients}`,
            s.pronos,
          ])}
        />
        <p className={styles.note}>Pronos validés dans les 2 h après l&apos;envoi, avant le coup d&apos;envoi.</p>
      </Card>

      <Card title="Sources des comptes créés">
        <Table head={["Source", "Comptes"]} rows={stats.sources.map((s) => [s.source, s.count])} />
      </Card>

      <Card title="Christmas Cup, jour par jour">
        {stats.xmas.length === 0 && <p className={styles.note}>Aucun match tiré.</p>}
        {stats.xmas.map((day) => (
          <div key={day.day}>
            <h3 className={styles.day}>
              {dayLabel(day.day)} · {day.signups} inscrit(s)
            </h3>
            <MatchTable matches={day.matches} eligible={stats.eligible} />
          </div>
        ))}
      </Card>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>{title}</h2>
      {children}
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  if (rows.length === 0) return <p className={styles.note}>Rien sur la période.</p>;
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MatchTable({ matches, eligible }: { matches: StatsMatch[]; eligible: number }) {
  return (
    <Table
      head={["Match", "Prono", "Paris perso", "En attente"]}
      rows={matches.map((m) => [
        `${m.label} · ${parisDateTimeLabel(m.scheduledAt)}`,
        `${m.participation.predictors}/${eligible}`,
        `${m.participation.bettors}/${eligible} (${m.participation.bets})`,
        m.participation.pendingBets,
      ])}
    />
  );
}
