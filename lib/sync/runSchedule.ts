import { COMMON_TAGS, invalidateCommonData } from "@/lib/cache/commonData";
import { getServiceClient } from "@/lib/supabase/service";
import { writeSyncLog } from "@/lib/sync/logging";
import { syncSchedule, type SyncScheduleResult } from "@/lib/sync/schedule";
import { HighlightlyApiError } from "@/lib/nba/client";

// Passage complet de la synchro calendrier : synchro + invalidation du cache +
// journal sync_logs. Partagé par la route /api/sync/schedule (cron, GitHub,
// manuel) et par le déclenchement immédiat après qualification
// (lib/sync/scheduleAfterAdvance.ts). `trigger` préfixe le résumé du journal.

export function summarizeSchedule(result: SyncScheduleResult): string {
  return (
    `${result.created} créé(s), ${result.updated} mis à jour.` +
    (result.skipped.length > 0
      ? ` Ignorés : ${result.skipped.map((s) => `#${s.highlightlyMatchId} (${s.reason})`).join("; ")}.`
      : "") +
    (result.ignoredNotDrawn > 0 ? ` ${result.ignoredNotDrawn} match(s) non tiré(s) ignoré(s) (Match du jour).` : "") +
    (result.dayMoved.length > 0
      ? ` Match du jour déplacé de jour NY : ${result.dayMoved
          .map((d) => `#${d.highlightlyMatchId} (tiré ${d.slotDay}, désormais ${d.newNyDay})`)
          .join("; ")}.`
      : "") +
    (result.unrecognizedStatuses.length > 0
      ? ` Statuts Highlightly non reconnus (retombés sur IN_PROGRESS) : ${result.unrecognizedStatuses
          .map((s) => `#${s.highlightlyMatchId} ("${s.description}")`)
          .join("; ")}.`
      : "")
  );
}

export type RunScheduleOutcome =
  | { ok: true; result: SyncScheduleResult }
  | { ok: false; message: string };

export async function runScheduleSync(referenceDate: Date, trigger?: string): Promise<RunScheduleOutcome> {
  const supabase = getServiceClient();
  const prefix = trigger ? `[${trigger}] ` : "";
  try {
    const result = await syncSchedule(referenceDate);
    invalidateCommonData(COMMON_TAGS.matches, COMMON_TAGS.series, COMMON_TAGS.competition);
    await writeSyncLog(supabase, {
      syncType: "SCHEDULE",
      endpoint: "/matches",
      success: true,
      summary: prefix + summarizeSchedule(result),
      requestsRemaining: result.requestsRemaining,
    });
    return { ok: true, result };
  } catch (error) {
    invalidateCommonData(COMMON_TAGS.matches, COMMON_TAGS.series, COMMON_TAGS.competition);
    const message =
      error instanceof HighlightlyApiError || error instanceof Error ? error.message : "Erreur inconnue.";
    await writeSyncLog(supabase, {
      syncType: "SCHEDULE",
      endpoint: "/matches",
      success: false,
      summary: prefix + message,
      requestsRemaining: null,
    });
    return { ok: false, message };
  }
}
