import { deliveryCounts, type BroadcastCounts } from "@/lib/admin-notify/run";
import { isFresh, type BroadcastChannels, type BroadcastKind, type BroadcastTarget } from "@/lib/admin-notify";
import { SW_VERSION } from "@/lib/admin-notify/config";
import { requireAdmin, isFailure } from "@/lib/admin/requireAdmin";
import { getServiceClient } from "@/lib/supabase/service";

// Données de /admin/notifications (service_role, après la garde admin).

const HISTORY_SIZE = 30;

export type HistoryItem = {
  id: string;
  createdAt: string;
  scheduledAt: string | null;
  sentAt: string | null;
  kind: BroadcastKind;
  title: string;
  body: string;
  target: BroadcastTarget;
  channels: BroadcastChannels;
  status: string;
  isTest: boolean;
  counts: Partial<BroadcastCounts>;
};

export type TemplateItem = {
  id: string;
  name: string;
  kind: BroadcastKind;
  title: string;
  body: string;
  emailBody: string;
  url: string;
};

export type AdminNotificationsData = {
  /** false : la migration n'est pas encore poussée. */
  available: boolean;
  players: { id: string; pseudo: string }[];
  competitions: { id: string; name: string; status: string }[];
  history: HistoryItem[];
  templates: TemplateItem[];
  /** Appareils frais, dont ceux qui ont le service worker à jour. */
  devices: { fresh: number; upToDate: number };
};

export async function getAdminNotificationsData(): Promise<AdminNotificationsData> {
  const empty: AdminNotificationsData = {
    available: false,
    players: [],
    competitions: [],
    history: [],
    templates: [],
    devices: { fresh: 0, upToDate: 0 },
  };
  if (isFailure(await requireAdmin())) return empty;
  const client = getServiceClient();

  const [players, competitions, broadcasts, templates, devices] = await Promise.all([
    client.from("users").select("id, pseudo").eq("status", "ACTIVE").order("pseudo"),
    client.from("competitions").select("id, name, status").order("created_at", { ascending: false }),
    client.from("admin_broadcasts").select("*").order("created_at", { ascending: false }).limit(HISTORY_SIZE),
    client.from("admin_broadcast_templates").select("*").order("name"),
    client.from("push_subscriptions").select("last_seen_at, sw_version"),
  ]);
  if (broadcasts.error || templates.error || devices.error) return empty;

  const history = await Promise.all(
    (broadcasts.data ?? []).map(async (row) => ({
      id: row.id as string,
      createdAt: row.created_at as string,
      scheduledAt: row.scheduled_at as string | null,
      sentAt: row.sent_at as string | null,
      kind: row.kind as BroadcastKind,
      title: row.title as string,
      body: row.body as string,
      target: row.target as BroadcastTarget,
      channels: row.channels as BroadcastChannels,
      status: row.status as string,
      isTest: row.is_test as boolean,
      // Les accusés arrivent après l'envoi : compteurs relus à l'affichage.
      counts: {
        ...(row.counts as Partial<BroadcastCounts>),
        ...(row.status === "scheduled" || row.status === "cancelled" ? {} : await deliveryCounts(client, row.id as string)),
      },
    }))
  );

  const now = Date.now();
  const fresh = ((devices.data ?? []) as { last_seen_at: string; sw_version: string | null }[]).filter((d) => isFresh(d, now));

  return {
    available: true,
    players: (players.data ?? []) as { id: string; pseudo: string }[],
    competitions: (competitions.data ?? []) as { id: string; name: string; status: string }[],
    history,
    templates: (templates.data ?? []).map((t) => ({
      id: t.id as string,
      name: t.name as string,
      kind: t.kind as BroadcastKind,
      title: t.title as string,
      body: t.body as string,
      emailBody: (t.email_body as string | null) ?? "",
      url: t.url as string,
    })),
    devices: { fresh: fresh.length, upToDate: fresh.filter((d) => d.sw_version === SW_VERSION).length },
  };
}
