"use server";

import { revalidatePath } from "next/cache";
import { logAdminAction } from "@/lib/actions/audit";
import { isFailure, requireAdmin, type AdminSession } from "@/lib/admin/requireAdmin";
import { checkThemeInput, type ThemeInput } from "@/lib/weeklyTheme/validate";

// Semaines habillées (compétition ACTIVE). Session admin : la RLS
// (is_admin()) protège l'écriture, pas de service_role. L'identifiant de la
// compétition vient toujours du serveur.

export type ThemeActionResult = { success: true; message: string } | { success: false; error: string };

async function activeCompetitionId(session: AdminSession): Promise<string | null> {
  const { data } = await session.supabase
    .from("competitions")
    .select("id")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string }>();
  return data?.id ?? null;
}

// logAdminAction vide les caches de données communes ; ceci rafraîchit les
// écrans qui montrent la semaine.
function refresh() {
  for (const path of ["/play", "/play/results", "/leaderboard", "/home", "/admin/competitions/semaines"]) {
    revalidatePath(path);
  }
}

/** `publish` false : enregistre sans changer le statut (brouillon par défaut). */
export async function saveWeeklyTheme(input: ThemeInput, publish: boolean): Promise<ThemeActionResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const checked = checkThemeInput(input, Date.now());
  if ("error" in checked) return { success: false, error: checked.error };
  const competitionId = await activeCompetitionId(session);
  if (!competitionId) return { success: false, error: "Aucune compétition en cours." };

  const { weekEndDate, name, question, teams } = checked.value;
  const { data, error } = await session.supabase
    .from("weekly_themes")
    .upsert(
      {
        competition_id: competitionId,
        week_end_date: weekEndDate,
        name,
        question,
        team_abbreviations: teams,
        ...(publish ? { status: "PUBLISHED", published_at: new Date().toISOString() } : {}),
      },
      { onConflict: "competition_id,week_end_date" },
    )
    .select("id, status")
    .single<{ id: string; status: string }>();
  if (error || !data) return { success: false, error: `Enregistrement impossible : ${error?.message ?? "refusé"}` };

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: publish ? "PUBLISH_WEEKLY_THEME" : "SAVE_WEEKLY_THEME",
    targetType: "weekly_theme",
    targetId: data.id,
    after: { week_end_date: weekEndDate, teams, status: data.status },
  });
  refresh();
  if (publish) return { success: true, message: "Semaine publiée." };
  return { success: true, message: data.status === "PUBLISHED" ? "Semaine publiée mise à jour." : "Brouillon enregistré." };
}

export async function unpublishWeeklyTheme(weekEndDate: string): Promise<ThemeActionResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const competitionId = await activeCompetitionId(session);
  if (!competitionId) return { success: false, error: "Aucune compétition en cours." };

  const { data, error } = await session.supabase
    .from("weekly_themes")
    .update({ status: "DRAFT", published_at: null })
    .eq("competition_id", competitionId)
    .eq("week_end_date", weekEndDate)
    .eq("status", "PUBLISHED")
    .select("id")
    .maybeSingle<{ id: string }>();
  if (error) return { success: false, error: `Dépublication impossible : ${error.message}` };
  if (!data) return { success: false, error: "Cette semaine n'est pas publiée : recharge la page." };

  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "UNPUBLISH_WEEKLY_THEME",
    targetType: "weekly_theme",
    targetId: data.id,
  });
  refresh();
  return { success: true, message: "Semaine dépubliée." };
}
