import styles from "./Notifications.module.css";

// Aperçu purement CSS, approximatif : sert à repérer un titre ou un texte coupé.

export function NotificationPreview({ title, body }: { title: string; body: string }) {
  const banners = [
    { name: "iPhone", className: styles.bannerIos },
    { name: "Android", className: styles.bannerAndroid },
  ];
  return (
    <div>
      <div className={styles.previews}>
        {banners.map(({ name, className }) => (
          <div key={name} className={styles.phone}>
            <span className={styles.hint}>{name}</span>
            <div className={className}>
              <span className={styles.bannerApp}>Panier Ballon · maintenant</span>
              <p className={styles.bannerTitle}>{title || "Titre"}</p>
              <p className={styles.bannerText}>{body || "Texte de la notification"}</p>
            </div>
          </div>
        ))}
      </div>
      <p className={styles.hint}>Aperçu approximatif : la coupure dépend du téléphone et de la taille du texte.</p>
    </div>
  );
}
