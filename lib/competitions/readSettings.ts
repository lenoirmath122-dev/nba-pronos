import type { SupabaseClient } from "@supabase/supabase-js";
import type { CompetitionSettingsRow } from "./settings";
import type { CompetitionType } from "./types";

// Lecture des réglages. `select("*")` exprès : tant que la migration n'est pas
// appliquée, les colonnes sont simplement absentes (repli de ./settings.ts),
// sans erreur. Toute erreur restante est donc une VRAIE erreur : elle remonte,
// pour ne jamais publier avec le repli des matchs qui doivent rester cachés.
// Aucun import d'exécution (chargé tel quel par scripts/*.mjs).

export type CompetitionRowWithSettings = CompetitionSettingsRow & {
  id: string;
  name: string;
  type: CompetitionType;
};

export async function readAllCompetitionRows(supabase: SupabaseClient): Promise<CompetitionRowWithSettings[]> {
  const { data, error } = await supabase.from("competitions").select("*");
  if (error) throw new Error(`Réglages des compétitions : ${error.message}`);
  return (data ?? []) as CompetitionRowWithSettings[];
}

export async function readActiveCompetitionRow(supabase: SupabaseClient): Promise<CompetitionRowWithSettings | null> {
  const { data, error } = await supabase.from("competitions").select("*").eq("status", "ACTIVE").maybeSingle();
  if (error) throw new Error(`Compétition active : ${error.message}`);
  return (data ?? null) as CompetitionRowWithSettings | null;
}
