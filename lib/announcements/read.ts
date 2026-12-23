import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { readAnnouncements, type Announcements } from "./content";

// La table des annonces est réservée aux admins : les pages joueurs la lisent
// ici, avec la clé de service, et ne renvoient que ce qu'elles affichent.

export type AnnouncementsRead =
  /** Compétition d'avant les annonces : les popups existantes s'appliquent. */
  | { status: "none" }
  | { status: "ok"; content: Announcements | null }
  | { status: "error" };

export async function readCompetitionAnnouncements(competitionId: string): Promise<AnnouncementsRead> {
  try {
    const { data, error } = await getServiceClient()
      .from("competition_announcements")
      .select("content")
      .eq("competition_id", competitionId)
      .maybeSingle<{ content: unknown }>();
    // Table absente (migration pas encore appliquée) : comme aucune ligne.
    if (error) return error.code === "42P01" || error.code === "PGRST205" ? { status: "none" } : { status: "error" };
    return data ? { status: "ok", content: readAnnouncements(data.content) } : { status: "none" };
  } catch {
    return { status: "error" };
  }
}
