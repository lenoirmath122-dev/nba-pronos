import { healthIssues } from "@/lib/admin/health";
import { DAILY_COST_CAP_USD, POPUP_DAILY_COST_CAP_USD, getTodaySpendUsd } from "@/lib/ai/usageTracking";
import { parisDateKey } from "@/lib/dates/paris";
import { getLatestHighlightlyQuota, SYNC_TYPE_LABELS, type SyncType } from "@/lib/queries/admin-sync-logs";
import { LOW_QUOTA_THRESHOLD } from "@/lib/sync/logging";
import { getServerClient } from "@/lib/supabase/server";

// Santé du système pour l'accueil admin. Un échec de plus de 7 jours n'est
// plus signalé (une synchro abandonnée resterait rouge pour toujours).

const SYNC_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export async function getAdminHealth(): Promise<string[]> {
  const supabase = await getServerClient();
  const nowMs = Date.now();
  const [{ data }, quota, aiSpend, popupSpend] = await Promise.all([
    supabase
      .from("sync_logs")
      .select("sync_type, success, summary")
      .gte("created_at", new Date(nowMs - SYNC_WINDOW_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(300),
    getLatestHighlightlyQuota(),
    getTodaySpendUsd(),
    getTodaySpendUsd("popup"),
  ]);

  const latest = new Map<SyncType, { label: string; success: boolean; summary: string | null }>();
  for (const row of (data ?? []) as { sync_type: SyncType; success: boolean; summary: string | null }[]) {
    if (!latest.has(row.sync_type)) {
      latest.set(row.sync_type, { label: SYNC_TYPE_LABELS[row.sync_type] ?? row.sync_type, ...row });
    }
  }

  return healthIssues({
    latestSyncs: [...latest.values()],
    quotaRemaining:
      quota && parisDateKey(Date.parse(quota.createdAt)) === parisDateKey(nowMs) ? quota.requestsRemaining : null,
    lowQuotaThreshold: LOW_QUOTA_THRESHOLD,
    aiSpends: [
      { label: "paris", spentUsd: aiSpend, capUsd: DAILY_COST_CAP_USD },
      { label: "popup", spentUsd: popupSpend, capUsd: POPUP_DAILY_COST_CAP_USD },
    ],
  });
}
