import { getCompetitionRows } from "@/lib/cache/commonData";
import { getServerClient } from "@/lib/supabase/server";

/** Pronos perso de la compétition en cours. Activés par défaut : colonne
 *  absente, aucune compétition ou lecture en échec. L'écriture, elle, est
 *  refusée par la base (trigger trg_personal_bets). */
export async function personalBetsEnabled(): Promise<boolean> {
  try {
    const rows = await getCompetitionRows(await getServerClient());
    const active = rows.find((row) => (row as { status?: string }).status === "ACTIVE");
    return (active as { personal_bets?: boolean } | undefined)?.personal_bets !== false;
  } catch {
    return true;
  }
}
