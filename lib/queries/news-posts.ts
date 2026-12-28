import "server-only";
import { cache } from "react";
import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import { NEWS_RECENT_MAX, newsVisibleSince, splitNewsPosts, type NewsPost } from "@/lib/newsPosts";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Infos de l'Actualité. Lecture en service_role (aucune policy sur news_posts),
// derrière la garde de session. Table absente ou erreur : aucune info, l'écran
// Actualité reste intact.

type Row = { id: string; title: string; body: string; url: string | null; created_at: string; pinned_at: string | null };

const COLUMNS = "id, title, body, url, created_at, pinned_at";
const ADMIN_LIST_MAX = 50;

const toPost = (row: Row): NewsPost => ({
  id: row.id,
  title: row.title,
  body: row.body,
  url: row.url,
  createdAt: row.created_at,
  pinnedAt: row.pinned_at,
});

const visible = () => getServiceClient().from("news_posts").select(COLUMNS).is("removed_at", null);

/** Infos affichées au joueur (une seule lecture par requête : layout + page). */
export const getNewsPosts = cache(async (): Promise<{ pinned: NewsPost[]; recent: NewsPost[] }> => {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { pinned: [], recent: [] };

  const nowMs = Date.now();
  const [pinned, recent] = await Promise.all([
    visible().not("pinned_at", "is", null).order("pinned_at", { ascending: false }).returns<Row[]>(),
    visible()
      .is("pinned_at", null)
      .gte("created_at", new Date(newsVisibleSince(nowMs)).toISOString())
      .order("created_at", { ascending: false })
      .limit(NEWS_RECENT_MAX)
      .returns<Row[]>(),
  ]);
  return splitNewsPosts([...(pinned.data ?? []), ...(recent.data ?? [])].map(toPost), nowMs);
});

export type AdminNewsData = {
  /** false : la migration n'est pas encore poussée. */
  available: boolean;
  posts: NewsPost[];
};

/** Infos non retirées, épinglées d'abord, pour /admin/actualites. */
export async function getAdminNewsPosts(): Promise<AdminNewsData> {
  if (isFailure(await requireAdmin())) return { available: false, posts: [] };
  const { data, error } = await visible()
    .order("pinned_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(ADMIN_LIST_MAX)
    .returns<Row[]>();
  if (error) return { available: false, posts: [] };
  return { available: true, posts: (data ?? []).map(toPost) };
}
