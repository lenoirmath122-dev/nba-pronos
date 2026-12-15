import { redirect } from "next/navigation";
import { getProfileData } from "@/lib/queries/profile";
import { SubPageShell } from "@/components/ui/SubPageShell";
import { NotificationSettings } from "@/components/profile/NotificationSettings";
import { EmailNotificationSettings } from "@/components/profile/EmailNotificationSettings";
import styles from "@/components/profile/profileShared.module.css";

export default async function NotificationsPage() {
  const profile = await getProfileData();
  if (!profile) redirect("/login");

  return (
    <SubPageShell title="Notifications">
      <section className={`${styles.section} glass-card`}>
        <NotificationSettings
          initialPreference={profile.notificationPreference}
          initialRecapEnabled={profile.recapEnabled}
          initialPopupMentionsOptOut={profile.popupMentionsOptOut}
        />
      </section>
      <section className={`${styles.section} glass-card`} aria-labelledby="email-notifications-title">
        <h2 id="email-notifications-title" className={styles.sectionTitle}>
          Notifications par email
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
    </SubPageShell>
  );
}
