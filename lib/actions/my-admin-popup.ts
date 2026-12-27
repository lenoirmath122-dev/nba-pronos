"use server";

import { isPopupActive, type MyAdminPopup } from "@/lib/adminPopup";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Annonce libre côté joueur. admin_popups n'a aucune policy : lecture en
// service_role après vérification de la session, et seuls les champs affichés
// sortent. Seule la DERNIÈRE ligne compte : la retirer n'en ressort aucune.

export async function getMyAdminPopup(): Promise<MyAdminPopup | null> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await getServiceClient()
    .from("admin_popups")
    .select("id, title, body, url, ends_at, retracted_at")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<MyAdminPopup & { ends_at: string; retracted_at: string | null }>();
  if (error || !data || !isPopupActive(data, Date.now())) return null;

  return { id: data.id, title: data.title, body: data.body, url: data.url };
}
