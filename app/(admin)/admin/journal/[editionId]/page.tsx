import Link from "next/link";
import { notFound } from "next/navigation";
import { JournalEditionActions } from "@/components/admin/nightJournal/JournalEditionActions";
import { JournalEditor } from "@/components/admin/nightJournal/JournalEditor";
import { JournalPreviewPanel, type PreviewProfile } from "@/components/admin/nightJournal/JournalPreviewPanel";
import { editorFields } from "@/lib/nightJournal/admin/edit";
import { STATUS_LABEL, VIEW_SOURCES, VIEW_SOURCE_LABEL, splitWarnings, warningLabel } from "@/lib/nightJournal/admin/present";
import { adminClient, adminUsers, readEditionDetail } from "@/lib/nightJournal/admin/queries";
import { toNightJournalPayload } from "@/lib/nightJournal/view";
import { detokenize } from "@/lib/weeklyPopup/tokens";
import styles from "../page.module.css";

// Une régénération (appel IA) est attendue dans la requête de la page : même
// durée maximale que la popup hebdo (Fluid Compute, 300 s).
export const maxDuration = 300;

const frenchDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const frenchDateTime = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const EDITABLE = ["DRAFT", "BLOCKED", "SCHEDULED", "PUBLISHED"];

export default async function AdminJournalEditionPage({ params }: { params: Promise<{ editionId: string }> }) {
  const { editionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(editionId)) notFound();
  const detail = await readEditionDetail(adminClient(), editionId);
  if (!detail) notFound();
  const { edition, users, personals, stats } = detail;
  const content = edition.content;
  const admin = adminUsers(users);
  const { blocking, others } = splitWarnings(edition.warnings);

  // Aperçu : ce que verrait un joueur (jetons résolus côté serveur, discrets et supprimés compris).
  const raw = {
    editionId: edition.id,
    version: edition.version,
    publishedAt: edition.published_at ?? new Date().toISOString(),
    autoShow: false,
    names: Object.fromEntries([...users.values()].filter((u) => !u.optOut && u.status === "ACTIVE").map((u) => [u.id, u.pseudo])),
    discreet: [...users.values()].filter((u) => u.optOut).map((u) => u.id),
  };
  const payload = content ? toNightJournalPayload({ ...raw, content, me: null }) : null;
  const profiles: PreviewProfile[] = [];
  if (content) {
    const seen = new Set<string>();
    for (const p of personals) {
      if (seen.has(p.scenario)) continue;
      seen.add(p.scenario);
      // `toNightJournalPayload` résout la vue entière : on lui donne un contenu vide, seul `me` nous intéresse.
      const me = toNightJournalPayload({ ...raw, content: {} as never, me: p.edition }).view.me;
      if (me) profiles.push({ key: p.userId, scenario: p.scenario, pseudo: users.get(p.userId.toLowerCase())?.pseudo ?? "joueur", me });
    }
  }

  const status = edition.status;

  return (
    <div className={styles.page}>
      <p className={styles.meta}>
        <Link href="/admin/journal">← Toutes les éditions</Link>
      </p>
      <h1 className={styles.title}>
        Journal du {frenchDate(edition.recap_date)} · v{edition.version}
      </h1>

      <section className={styles.card}>
        <p>
          <span className={`${styles.badge} ${styles[`badge${status}`] ?? ""}`}>{STATUS_LABEL[status]}</span>
        </p>
        <p className={styles.meta}>
          {detail.competitionName}
          {edition.model ? ` · ${edition.model}` : ""}
          {edition.prompt_version ? ` · ${edition.prompt_version}` : ""} · {detail.fallbacks} texte(s) de repli · coût {detail.costUsd.toFixed(3)} $
        </p>
        {edition.published_at ? <p className={styles.meta}>Publiée le {frenchDateTime(edition.published_at)}{edition.expires_at ? ` · fin d'affichage ${frenchDateTime(edition.expires_at)}` : ""}</p> : null}
        {status === "SCHEDULED" && edition.publish_at ? <p className={styles.meta}>Publication programmée le {frenchDateTime(edition.publish_at)}</p> : null}
        {status === "GENERATING" ? <p className={styles.meta}>Une génération est en cours : recharge la page dans un instant.</p> : null}
        {status === "SUPERSEDED" ? <p className={styles.meta}>Version remplacée par une régénération : lecture seule.</p> : null}
      </section>

      {blocking.length > 0 && (
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Avertissements bloquants</h2>
          <ul className={styles.list}>
            {blocking.map((w, i) => (
              <li key={`${w.code}-${i}`} className={styles.alertItem}>
                <strong>{warningLabel(w.code)}</strong> — {detokenize(w.detail, admin)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {others.length > 0 && (
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Avertissements</h2>
          <ul className={styles.list}>
            {others.map((w, i) => (
              <li key={`${w.code}-${i}`}>
                <strong>{warningLabel(w.code)}</strong> — {detokenize(w.detail, admin)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>Actions</h2>
        <JournalEditionActions
          key={`${edition.id}:${status}:${edition.updated_at}`}
          editionId={edition.id}
          status={status}
          blocking={blocking.length}
          hasContent={content !== null}
          canResend={detail.canResend}
        />
      </section>

      {payload && content ? (
        <>
          <section className={styles.card}>
            <h2 className={styles.sectionTitle}>Aperçu joueur</h2>
            <JournalPreviewPanel view={payload.view} names={payload.names} profiles={profiles} />
          </section>

          <section className={styles.card}>
            <h2 className={styles.sectionTitle}>Texte de « La nuit de la ligue »</h2>
            <JournalEditor
              key={`${edition.id}:${edition.updated_at}`}
              editionId={edition.id}
              initial={editorFields(content, admin)}
              canEdit={EDITABLE.includes(status)}
              published={status === "PUBLISHED"}
            />
          </section>
        </>
      ) : (
        <p className={styles.empty}>Cette édition n&apos;a pas de contenu.</p>
      )}

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>Lecture</h2>
        <dl className={styles.statGrid}>
          <div className={styles.stat}>
            <dd className={styles.statValue}>{stats.concerned}</dd>
            <dt className={styles.statLabel}>joueurs concernés</dt>
          </div>
          <div className={styles.stat}>
            <dd className={styles.statValue}>{stats.viewers}</dd>
            <dt className={styles.statLabel}>joueurs ayant vu</dt>
          </div>
          {VIEW_SOURCES.map((s) => (
            <div key={s} className={styles.stat}>
              <dd className={styles.statValue}>{stats.bySource[s]}</dd>
              <dt className={styles.statLabel}>{VIEW_SOURCE_LABEL[s]}</dt>
            </div>
          ))}
        </dl>
        <p className={styles.meta}>La source est celle de la première ouverture du joueur.</p>
      </section>
    </div>
  );
}
