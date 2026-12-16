import { BroadcastHistory } from "@/components/admin/notifications/BroadcastHistory";
import { NotificationComposer } from "@/components/admin/notifications/NotificationComposer";
import { ADMIN_PUSH_EMAIL_FALLBACK, FALLBACK_ADOPTION_TARGET } from "@/lib/admin-notify/config";
import { getAdminNotificationsData } from "@/lib/queries/admin-notifications";
import styles from "./page.module.css";

// Notifications admin (chantier NOTIFS_ADMIN) : annonces, relances, message à un
// joueur, incident. Un envoi immédiat est attendu dans la requête de cette page.
export const maxDuration = 300;

export default async function AdminNotificationsPage() {
  const data = await getAdminNotificationsData();
  const { fresh, upToDate } = data.devices;
  const adoption = fresh === 0 ? 0 : Math.round((upToDate / fresh) * 100);

  return (
    <div className={styles.page}>
      <h2 className={styles.title}>Notifications</h2>

      {!data.available ? (
        <p className={styles.notice}>Indisponible : la migration 20261219090000 n&apos;est pas encore poussée.</p>
      ) : (
        <>
          <NotificationComposer players={data.players} competitions={data.competitions} templates={data.templates} />

          <section className={styles.card}>
            <h3 className={styles.sectionTitle}>Historique</h3>
            <p className={styles.meta}>
              Appareils actifs à jour (accusés de réception) : {upToDate} / {fresh} ({adoption} %). Rattrapage e-mail des
              push non reçus : {ADMIN_PUSH_EMAIL_FALLBACK ? "activé" : `désactivé, à activer à partir de ${FALLBACK_ADOPTION_TARGET} %`}.
            </p>
            <BroadcastHistory items={data.history} players={data.players} competitions={data.competitions} />
          </section>
        </>
      )}
    </div>
  );
}
