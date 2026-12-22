import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceClient } from "@/lib/supabase/service";

// Nom de la ligue affiché à un visiteur sur /rejoindre/<code>. Il n'est membre
// de rien : la RLS ne lui montre aucune ligue, d'où service_role ici. Seul le
// NOM sort, et seulement pour qui détient le code exact d'une ligue ouverte.

const CODE_PATTERN = /^[A-Z0-9-]{1,64}$/;

export async function getInvitedLeagueName(rawCode: string, client?: SupabaseClient): Promise<string | null> {
  const code = rawCode.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) return null;
  try {
    const supabase = client ?? getServiceClient();
    const { data: secret } = await supabase.from("league_secrets").select("league_id").eq("code", code).maybeSingle();
    if (!secret) return null;
    const { data: league } = await supabase
      .from("leagues")
      .select("name")
      .eq("id", (secret as { league_id: string }).league_id)
      .is("closed_at", null)
      .maybeSingle();
    return (league as { name: string } | null)?.name ?? null;
  } catch (error) {
    console.error("getInvitedLeagueName: échec non bloquant", error);
    return null;
  }
}
