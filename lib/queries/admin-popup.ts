import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import { isPopupActive } from "@/lib/adminPopup";
import { getServiceClient } from "@/lib/supabase/service";

// Popup d'annonce en cours, pour /admin/notifications. Lue à part des données
// de notification : sans la migration, seule cette carte est indisponible.

export type AdminPopupData = {
  /** false : la migration n'est pas encore poussée. */
  available: boolean;
  current: { id: string; title: string; body: string; url: string | null; endsAt: string } | null;
};

export async function getAdminPopupData(): Promise<AdminPopupData> {
  if (isFailure(await requireAdmin())) return { available: false, current: null };
  const { data, error } = await getServiceClient()
    .from("admin_popups")
    .select("id, title, body, url, ends_at, retracted_at")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; title: string; body: string; url: string | null; ends_at: string; retracted_at: string | null }>();
  if (error) return { available: false, current: null };
  if (!data || !isPopupActive(data, Date.now())) return { available: true, current: null };
  return {
    available: true,
    current: { id: data.id, title: data.title, body: data.body, url: data.url, endsAt: data.ends_at },
  };
}
