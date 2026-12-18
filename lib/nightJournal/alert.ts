import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceClient } from "@/lib/supabase/service";
import { sendPushToAdmins } from "@/lib/push/admins";
import type { EditionStatus } from "./content";
import { STALE_GENERATING_MS } from "./generate";

// Journal de la nuit — alerte admin à l'heure d'envoi du récap quand l'édition
// du jour n'est pas publiable telle quelle (patron de lib/weeklyPopup/notify.ts :
// push aux admins, tampon posé AVANT l'envoi, retiré si l'envoi n'a pas eu lieu).
// Textes fixes, aucun contenu de joueur. Ne lève jamais.
//
// États alertés : BLOCKED (avertissement bloquant), DRAFT (brouillon non publié :
// le récap part sans lien), GENERATING périmée (génération coupée) et « failed »
// (génération en erreur, aucune ligne). Dédoublonnage par édition et par état
// (`night_journal_editions.admin_alert_state`, migration 20261223120000) : un
// changement d'état réalerte, un passage de cron de plus non. Sans la colonne
// (migration pas poussée) l'alerte part quand même, sans dédoublonnage.

type Client = SupabaseClient;

export type JournalAlertState = "BLOCKED" | "DRAFT" | "STALE" | "FAILED";

export function alertPayload(state: JournalAlertState, recapDate: string): { title: string; body: string; url: string } {
  const day = `${recapDate.slice(8, 10)}/${recapDate.slice(5, 7)}`;
  switch (state) {
    case "BLOCKED":
      return { title: "Journal de la nuit bloqué", body: `Édition du ${day} : avertissement bloquant, récap parti sans lien.`, url: "/admin/journal" };
    case "DRAFT":
      return { title: "Journal de la nuit à publier", body: `Édition du ${day} en brouillon : récap parti sans lien, à relire et publier.`, url: "/admin/journal" };
    case "STALE":
      return { title: "Journal de la nuit : génération coupée", body: `Édition du ${day} restée en cours de génération : à régénérer.`, url: "/admin/journal" };
    case "FAILED":
      return { title: "Journal de la nuit : génération en échec", body: `Édition du ${day} non générée : récap parti sans lien, nouvel essai au prochain passage.`, url: "/admin/journal" };
  }
}

type Row = { id: string; status: EditionStatus; generation_started_at: string | null; admin_alert_state?: string | null };

/** Pur : l'état à signaler pour une édition lue, ou null (publiée, programmée, archivée…). */
export function alertStateOf(row: Pick<Row, "status" | "generation_started_at">, nowMs: number): JournalAlertState | null {
  if (row.status === "BLOCKED") return "BLOCKED";
  if (row.status === "DRAFT") return "DRAFT";
  if (row.status === "GENERATING") {
    const started = row.generation_started_at ? Date.parse(row.generation_started_at) : 0;
    return nowMs - started > STALE_GENERATING_MS ? "STALE" : null;
  }
  return null;
}

/**
 * À appeler à partir de l'heure d'envoi. `generationFailed` : la génération du
 * passage a échoué sans laisser de ligne (alerte sans dédoublonnage par ligne).
 */
export async function alertAdminsAboutEdition(
  recapDate: string,
  nowMs: number,
  options: { generationFailed?: boolean } = {},
  deps: { client?: Client; send?: typeof sendPushToAdmins } = {},
): Promise<{ sent: boolean; state: JournalAlertState | null }> {
  const send = deps.send ?? sendPushToAdmins;
  try {
    const supabase = deps.client ?? getServiceClient();
    const { data: comp } = await supabase
      .from("competitions")
      .select("id")
      .eq("status", "ACTIVE")
      .eq("night_journal", true)
      .maybeSingle<{ id: string }>();
    if (!comp) return { sent: false, state: null };

    // Lecture avec le tampon ; sans la colonne, relecture sans elle.
    let withStamp = true;
    let res: { data: unknown; error: { message: string } | null } = await supabase
      .from("night_journal_editions")
      .select("id, status, generation_started_at, admin_alert_state")
      .eq("competition_id", comp.id)
      .eq("recap_date", recapDate)
      .not("status", "in", "(SUPERSEDED,ARCHIVED)");
    if (res.error) {
      withStamp = false;
      res = await supabase
        .from("night_journal_editions")
        .select("id, status, generation_started_at")
        .eq("competition_id", comp.id)
        .eq("recap_date", recapDate)
        .not("status", "in", "(SUPERSEDED,ARCHIVED)");
    }
    if (res.error) return { sent: false, state: null };
    const row = ((res.data ?? []) as Row[])[0] ?? null;

    const state: JournalAlertState | null = row ? alertStateOf(row, nowMs) : options.generationFailed ? "FAILED" : null;
    if (!state) return { sent: false, state: null };

    if (row && withStamp) {
      if (row.admin_alert_state === state) return { sent: false, state };
      const { error } = await supabase.from("night_journal_editions").update({ admin_alert_state: state }).eq("id", row.id);
      if (error) withStamp = false; // colonne absente : alerte sans dédoublonnage
    }
    const delivery = await send(alertPayload(state, recapDate));
    if (!delivery.ok) {
      // Aucun admin abonné ou envoi en échec : tampon retiré, l'alerte sera retentée.
      if (row && withStamp) await supabase.from("night_journal_editions").update({ admin_alert_state: row.admin_alert_state ?? null }).eq("id", row.id);
      return { sent: false, state };
    }
    return { sent: true, state };
  } catch (error) {
    console.error("[night-journal] alerte admin : échec non bloquant", error instanceof Error ? error.name : "Error");
    return { sent: false, state: null };
  }
}
