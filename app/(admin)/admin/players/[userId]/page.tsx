import Link from "next/link";
import { notFound } from "next/navigation";
import { EmailReveal } from "@/components/admin/players/EmailReveal";
import { PlayerBadges } from "@/components/admin/players/PlayerBadges";
import { SensitiveActions } from "@/components/admin/players/SensitiveActions";
import styles from "@/components/admin/players/Players.module.css";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import { getPlayerSheet } from "@/lib/queries/admin-player-sheet";
import pageStyles from "../page.module.css";

export default async function AdminPlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ playersError?: string }>;
}) {
  const [{ userId }, { playersError }] = await Promise.all([params, searchParams]);
  const sheet = await getPlayerSheet(userId);
  if (!sheet) notFound();
  const { player } = sheet;
  // eslint-disable-next-line react-hooks/purity -- composant serveur, rendu une fois par requête
  const nowMs = Date.now();

  return (
    <div className={pageStyles.page}>
      <Link href="/admin/players" className={styles.name}>
        ← Tous les joueurs
      </Link>
      <h1 className={pageStyles.title}>{player.pseudo}</h1>

      <section className={styles.card}>
        <PlayerBadges player={player} nowMs={nowMs} />
        <p className={styles.meta}>
          Inscrit le {parisDateTimeLabel(player.createdAt)}
          {" · "}
          {player.lastSeenAt ? `vu le ${parisDateTimeLabel(player.lastSeenAt)}` : "aucune visite enregistrée"}
          {" · "}
          {player.pronoCount} prono(s), {player.betCount} pari(s) perso
        </p>
        <EmailReveal email={player.email} />
        <Link href={`/players/${player.userId}`} className={styles.name}>
          Voir le profil public →
        </Link>
      </section>

      <Section title="Derniers pronos" empty={sheet.pronos.length === 0}>
        {sheet.pronos.map((p) => (
          <li key={p.id}>
            {p.match} : {p.pick}
            {p.at && <span className={styles.meta}> · {parisDateTimeLabel(p.at)}</span>}
          </li>
        ))}
      </Section>

      <Section title="Derniers paris perso" empty={sheet.bets.length === 0}>
        {sheet.bets.map((b) => (
          <li key={b.id}>
            {b.description}
            <span className={styles.meta}>
              {" "}
              · {b.status}
              {b.match && ` · ${b.match}`} · {parisDateTimeLabel(b.at)}
            </span>
          </li>
        ))}
      </Section>

      <Section title="Ligues" empty={sheet.leagues.length === 0}>
        {sheet.leagues.map((l) => (
          <li key={l.id}>{l.name}</li>
        ))}
      </Section>

      <Section title="Rappels reçus" empty={sheet.reminders.length === 0}>
        {sheet.reminders.map((r) => (
          <li key={r.key}>
            {r.label}
            {r.detail && ` : ${r.detail}`}
            <span className={styles.meta}> · {parisDateTimeLabel(r.at)}</span>
          </li>
        ))}
      </Section>

      <SensitiveActions player={player} error={playersError} />
    </div>
  );
}

function Section({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
  return (
    <section className={styles.card}>
      <h2 className={styles.subtitle}>{title}</h2>
      {empty ? <p className={styles.meta}>Rien pour l&apos;instant.</p> : <ul className={styles.rows}>{children}</ul>}
    </section>
  );
}
