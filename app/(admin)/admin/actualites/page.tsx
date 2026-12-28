import { NewsPostsManager } from "@/components/admin/NewsPostsManager";
import { getAdminNewsPosts } from "@/lib/queries/news-posts";
import styles from "./page.module.css";

// Infos de l'Actualité : publier, épingler, modifier, retirer.
export default async function AdminNewsPage() {
  const { available, posts } = await getAdminNewsPosts();

  return (
    <div className={styles.page}>
      <h2 className={styles.title}>Infos de l&apos;Actualité</h2>
      {available ? (
        <NewsPostsManager posts={posts} />
      ) : (
        <p className={styles.notice}>Indisponible : la migration 20261228160555 n&apos;est pas encore poussée.</p>
      )}
    </div>
  );
}
