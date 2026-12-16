import { fetchAll } from "@/lib/admin/fetchAll";
import type { FilterablePlayer } from "@/lib/admin/playerFilters";
import { COUNTED_BET_STATUSES } from "@/lib/queries/admin-participation";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Lecture de Gestion des joueurs (SPEC_ECRAN_ADMIN_PLAYERS_V0_1 §1/§2,
// enrichie par CHANTIER_REFONTE_ADMIN lot 4).

export type PlayerRow = FilterablePlayer & {
  userId: string;
  isSelf: boolean;
  isLastActiveAdmin: boolean;
};

type UserRow = {
  id: string;
  pseudo: string;
  role: "PLAYER" | "ADMIN";
  status: "ACTIVE" | "DISABLED" | "PENDING";
  created_at: string;
  is_test?: boolean;
  tutorial_seen_at?: string | null;
};

export async function getPlayers(): Promise<PlayerRow[]> {
  const supabase = await getServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // "*" : l'écran reste utilisable même si une colonne récente manque en base.
  const [users, lastSeenRows, predictions, bets, nextMatch] = await Promise.all([
    fetchAll<UserRow>((from, to) => supabase.from("users").select("*").order("id").range(from, to)),
    // Dernière ouverture : table à part, lisible par l'admin seul (RLS).
    fetchAll<{ user_id: string; last_seen_at: string }>((from, to) =>
      supabase.from("user_last_seen").select("user_id, last_seen_at").order("user_id").range(from, to)
    ),
    fetchAll<{ user_id: string; match_id: string; validated_at: string | null }>((from, to) =>
      supabase
        .from("match_predictions")
        .select("user_id, match_id, validated_at")
        .neq("status", "DRAFT")
        .order("id")
        .range(from, to)
    ),
    fetchAll<{ user_id: string }>((from, to) =>
      supabase.from("bets").select("user_id").in("status", COUNTED_BET_STATUSES).order("id").range(from, to)
    ),
    supabase
      .from("matches")
      .select("id")
      .gt("scheduled_at", new Date().toISOString())
      .order("scheduled_at", { ascending: true })
      .limit(1)
      .maybeSingle<{ id: string }>(),
  ]);
  const nextMatchId = nextMatch.data?.id ?? null;
  const lastSeenById = new Map(lastSeenRows.map((r) => [r.user_id, r.last_seen_at]));
  const activeAdminCount = users.filter((u) => u.role === "ADMIN" && u.status === "ACTIVE").length;

  // Contact + push : e-mail dans auth.users et abonnements push (RLS
  // verrouillée sur user_id = auth.uid()) → lecture service_role, côté
  // serveur uniquement. Cette page n'est atteignable que par un ADMIN.
  const service = getServiceClient();
  const emailById = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data: list } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    const batch = list?.users ?? [];
    for (const au of batch) if (au.email) emailById.set(au.id, au.email);
    if (batch.length < 1000) break;
  }
  const subs = await fetchAll<{ user_id: string }>((from, to) =>
    service.from("push_subscriptions").select("user_id").order("id").range(from, to)
  );
  const devicesById = new Map<string, number>();
  for (const s of subs) devicesById.set(s.user_id, (devicesById.get(s.user_id) ?? 0) + 1);

  const pronoById = new Map<string, { count: number; last: string | null }>();
  const onNextMatch = new Set<string>();
  for (const p of predictions) {
    const entry = pronoById.get(p.user_id) ?? { count: 0, last: null };
    entry.count++;
    if (p.validated_at && (!entry.last || p.validated_at > entry.last)) entry.last = p.validated_at;
    pronoById.set(p.user_id, entry);
    if (p.match_id === nextMatchId) onNextMatch.add(p.user_id);
  }
  const betsById = new Map<string, number>();
  for (const b of bets) betsById.set(b.user_id, (betsById.get(b.user_id) ?? 0) + 1);

  return users.map((u) => ({
    userId: u.id,
    pseudo: u.pseudo,
    role: u.role,
    status: u.status,
    isTest: u.is_test ?? false,
    isSelf: u.id === user?.id,
    isLastActiveAdmin: u.role === "ADMIN" && u.status === "ACTIVE" && activeAdminCount === 1,
    email: emailById.get(u.id) ?? null,
    createdAt: u.created_at,
    lastSeenAt: lastSeenById.get(u.id) ?? null,
    tutorialSeenAt: u.tutorial_seen_at ?? null,
    lastPronoAt: pronoById.get(u.id)?.last ?? null,
    pronoCount: pronoById.get(u.id)?.count ?? 0,
    betCount: betsById.get(u.id) ?? 0,
    pushDevices: devicesById.get(u.id) ?? 0,
    onNextMatch: nextMatchId ? onNextMatch.has(u.id) : null,
  }));
}
