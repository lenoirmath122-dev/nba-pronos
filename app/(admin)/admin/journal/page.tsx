import Link from "next/link";
import { JournalSettingsForm } from "@/components/admin/nightJournal/JournalSettingsForm";
import { adminClient, listEditions, readActiveCompetition } from "@/lib/nightJournal/admin/queries";
import { STATUS_LABEL } from "@/lib/nightJournal/admin/present";
import styles from "./page.module.css";

// Journal de la nuit (Lot 3) : liste des éditions de la compétition active et
// réglages. Composant serveur, derrière le garde du layout admin (rôle + 2FA).

const frenchDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const frenchDateTime = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function AdminJournalPage({ searchParams }: { searchParams: Promise<{ versions?: string }> }) {
  const sp = await searchParams;
  const includeReplaced = sp.versions === "1";
  const client = adminClient();

  let error: string | null = null;
  let competition = null;
  let editions: Awaited<ReturnType<typeof listEditions>> = [];
  try {
    competition = await readActiveCompetition(client);
    if (competition) editions = await listEditions(client, competition.id, { includeReplaced });
  } catch (e) {
    error = e instanceof Error ? e.message : "Erreur inconnue.";
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Journal de la nuit</h1>
      {error ? <p className={styles.alert}>{error}</p> : null}
      {!error && !competition ? <p className={styles.empty}>Aucune compétition en cours.</p> : null}

      {competition ? (
        <>
          <p className={styles.meta}>
            {competition.name} · {competition.enabled ? "activé" : "désactivé"} ·{" "}
            <Link href="/admin/journal/apercu">aperçu avec des données d&apos;exemple</Link>
          </p>
          {!competition.enabled && (
            <p className={styles.notice}>Le Journal est éteint sur cette compétition : aucune édition n&apos;est générée. Active-le dans les réglages ci-dessous.</p>
          )}

          <section className={styles.card}>
            <h2 className={styles.sectionTitle}>Éditions</h2>
            {editions.length === 0 ? (
              <p className={styles.empty}>Aucune édition pour l&apos;instant.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className={styles.num}>Version</th>
                      <th>Statut</th>
                      <th className={styles.num}>Avertissements</th>
                      <th>Modèle</th>
                      <th className={styles.num}>Replis</th>
                      <th className={styles.num}>Coût</th>
                      <th className={styles.num}>Vues</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editions.map((e) => (
                      <tr key={e.id}>
                        <td>
                          <Link href={`/admin/journal/${e.id}`}>{frenchDate(e.recapDate)}</Link>
                        </td>
                        <td className={styles.num}>v{e.version}</td>
                        <td>
                          <span className={`${styles.badge} ${styles[`badge${e.status}`] ?? ""}`}>{STATUS_LABEL[e.status]}</span>
                          {e.status === "SCHEDULED" && e.publishAt ? <span className={styles.meta}> {frenchDateTime(e.publishAt)}</span> : null}
                        </td>
                        <td className={styles.num}>
                          {e.warnings === 0 ? "—" : e.blocking > 0 ? <span className={styles.blocking}>{e.blocking} bloquant{e.blocking > 1 ? "s" : ""} / {e.warnings}</span> : e.warnings}
                        </td>
                        <td>{e.model ?? "—"}</td>
                        <td className={styles.num}>{e.fallbacks}</td>
                        <td className={styles.num}>{e.costUsd > 0 ? `${e.costUsd.toFixed(3)} $` : "—"}</td>
                        <td className={styles.num}>{e.views}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className={styles.meta}>
              {includeReplaced ? <Link href="/admin/journal">Masquer les versions remplacées</Link> : <Link href="/admin/journal?versions=1">Afficher les versions remplacées</Link>}
            </p>
          </section>

          <section className={styles.card}>
            <h2 className={styles.sectionTitle}>Réglages</h2>
            <JournalSettingsForm enabled={competition.enabled} themeKey={competition.themeKey} autoPublish={competition.settings.autoPublish} />
          </section>
        </>
      ) : null}
    </div>
  );
}
