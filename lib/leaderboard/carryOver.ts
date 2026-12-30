import { getCompetitionRows, getUserScoreRows } from "@/lib/cache/commonData";
import type { getServerClient } from "@/lib/supabase/server";

// Joueurs de la compétition précédente, affichés à la suite du classement tant
// qu'ils n'ont pas encore marqué dans la nouvelle : sans eux, une compétition
// qui démarre montre un classement presque vide. Affichage seulement : ils
// n'ont ni rang ni points, et n'entrent ni dans les snapshots ni dans les
// champions.

type SupabaseServerClient = Awaited<ReturnType<typeof getServerClient>>;

type CompetitionLike = { id: string; name: string; status?: string | null; created_at?: string | null };

/** Dernière compétition archivée créée avant l'active. Les essais de l'admin
 *  (« Test… ») sont ignorés : ils n'ont pas de vrais joueurs. */
export function pickPreviousCompetitionId(competitions: readonly CompetitionLike[], activeId: string): string | null {
  const createdMs = (competition: CompetitionLike) => Date.parse(competition.created_at ?? "");
  const active = competitions.find((competition) => competition.id === activeId);
  if (!active) return null;
  const previous = competitions
    .filter(
      (competition) =>
        competition.status === "ARCHIVED" &&
        createdMs(competition) < createdMs(active) &&
        !/^test\b/i.test(competition.name.trim()),
    )
    .sort((a, b) => createdMs(b) - createdMs(a));
  return previous[0]?.id ?? null;
}

/** Joueurs classés dans la compétition précédente et absents de `scoredIds`,
 *  limités à la ligue si `scopeUserIds` est fourni. Une lecture en échec donne
 *  une liste vide : ce complément ne doit jamais casser le classement. */
export async function getCarryOverUserIds(
  supabase: SupabaseServerClient,
  activeCompetitionId: string,
  scoredIds: readonly string[],
  scopeUserIds: ReadonlySet<string> | null,
): Promise<string[]> {
  try {
    const previousId = pickPreviousCompetitionId(await getCompetitionRows(supabase), activeCompetitionId);
    if (!previousId) return [];
    const scored = new Set(scoredIds);
    return (await getUserScoreRows(supabase, previousId))
      .map((row) => row.user_id)
      .filter((id) => !scored.has(id) && (!scopeUserIds || scopeUserIds.has(id)));
  } catch {
    return [];
  }
}
