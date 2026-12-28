import Link from "next/link";
import type { NewsPost } from "@/lib/newsPosts";
import { NewsPostBody } from "./NewsPostBody";
import styles from "./NewsPostCard.module.css";

// Info publiée par l'admin sur l'Actualité. Texte rendu en nœud React (jamais
// de HTML), retours à la ligne conservés.

const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long" }).format(new Date(iso));

export function NewsPostCard({ post }: { post: NewsPost }) {
  const pinned = post.pinnedAt !== null;
  return (
    <article className={`${styles.card} ${pinned ? styles.pinned : ""} glass-card`}>
      <p className={styles.meta}>
        <span className={styles.kicker}>{pinned ? "📌 Épinglée" : "Info"}</span>
        <time dateTime={post.createdAt}>{dayLabel(post.createdAt)}</time>
      </p>
      <h2 className={styles.title}>{post.title}</h2>
      <NewsPostBody text={post.body} />
      {post.url && (
        <Link href={post.url} className={styles.link}>
          Voir
        </Link>
      )}
    </article>
  );
}
