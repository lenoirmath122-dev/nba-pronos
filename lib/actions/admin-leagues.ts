"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import { logAdminAction } from "@/lib/actions/audit";
import { toClientError } from "@/lib/actions/errors";
import { getAdminLeagues } from "@/lib/queries/admin-leagues";
import { getServiceClient } from "@/lib/supabase/service";

// Fermeture d'une ligue vide ou de test. L'éligibilité est relue ici : un
// vrai joueur a pu rejoindre depuis l'affichage.

export async function closeLeagueFormAction(formData: FormData): Promise<void> {
  const leagueId = String(formData.get("leagueId") ?? "");
  const error = await closeLeague(leagueId);
  redirect(error ? `/admin/community?leagueError=${encodeURIComponent(error)}` : "/admin/community");
}

async function closeLeague(leagueId: string): Promise<string | null> {
  const session = await requireAdmin();
  if (isFailure(session)) return session.error;

  const [league] = await getAdminLeagues(leagueId);
  if (!league) return "Ligue introuvable.";
  if (!league.flag) return "Cette ligue a de vrais joueurs : elle ne peut pas être fermée.";

  // Aucune policy update sur leagues : service_role, derrière la garde admin.
  const { error } = await getServiceClient()
    .from("leagues")
    .update({ closed_at: new Date().toISOString() })
    .eq("id", leagueId);
  if (error) return toClientError("closeLeague", error);

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "CLOSE_LEAGUE",
    targetType: "league",
    targetId: leagueId,
    after: { name: league.name, members: league.members.length },
  });
  revalidatePath("/admin/community");
  return null;
}
