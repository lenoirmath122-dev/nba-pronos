import { redirect } from "next/navigation";
import { getProfileData } from "@/lib/queries/profile";
import { SubPageShell } from "@/components/ui/SubPageShell";
import { NotificationSettings, PopupMentionsSetting } from "@/components/profile/NotificationSettings";
import { EmailNotificationSettings } from "@/components/profile/EmailNotificationSettings";
import styles from "@/components/profile/profileShared.module.css";

export default async function NotificationsPage() {
  const profile = await getProfileData();
  if (!profile) redirect("/login");

  return (
    <SubPageShell title="Notifications">
      <section className={`${styles.section} glass-card`} aria-labelledby="phone-notifications-title">
        <h2 id="phone-notifications-title" className={styles.sectionTitle}>
          Sur ton téléphone
        </h2>
        <NotificationSettings
          initialPreference={profile.notificationPreference}
          initialRecapEnabled={profile.recapEnabled}
        />
      </section>
      <section className={`${styles.section} glass-card`} aria-labelledby="email-notifications-title">
        <h2 id="email-notifications-title" className={styles.sectionTitle}>
          Par e-mail
        </h2>
        <EmailNotificationSettings
          initial={{
            reminders: profile.emailRemindersEnabled,
            results: profile.emailResultsEnabled,
            chat: profile.emailChatEnabled,
            news: profile.emailNewsEnabled,
          }}
          pushActive={profile.pushActive}
        />
      </section>
      <section className={`${styles.section} glass-card`} aria-labelledby="popup-title">
        <h2 id="popup-title" className={styles.sectionTitle}>
          La popup du lundi
        </h2>
        <PopupMentionsSetting initialOptOut={profile.popupMentionsOptOut} />
      </section>
    </SubPageShell>
  );
}
