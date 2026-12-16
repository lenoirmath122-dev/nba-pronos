import { fetchAll } from "@/lib/admin/fetchAll";
import { leagueFlag, type LeagueFlag } from "@/lib/admin/leagues";
import { getServerClient } from "@/lib/supabase/server";

// Ligues vues par l'admin (RLS leagues_select_admin). "*" : la liste reste
// lisible tant que closed_at / is_test ne sont pas poussées en base.

export type AdminLeague = {
  id: string;
  name: string;
  members: { pseudo: string; isTest: boolean }[];
  flag: LeagueFlag;
  closed: boolean;
};

export async function getAdminLeagues(leagueId?: string): Promise<AdminLeague[]> {
  const supabase = await getServerClient();
  let query = supabase.from("leagues").select("*").order("name");
  if (leagueId) query = query.eq("id", leagueId);
  const { data } = await query;
  const leagues = (data ?? []) as { id: string; name: string; closed_at?: string | null }[];
  if (leagues.length === 0) return [];

  const ids = leagues.map((l) => l.id);
  const memberships = await fetchAll<{ league_id: string; user_id: string }>((from, to) =>
    supabase
      .from("league_memberships")
      .select("league_id, user_id")
      .in("league_id", ids)
      .order("league_id")
      .order("user_id")
      .range(from, to)
  );
  const users = await fetchAll<{ id: string; pseudo: string; is_test?: boolean }>((from, to) =>
    supabase.from("users").select("*").order("id").range(from, to)
  );
  const userById = new Map(users.map((u) => [u.id, u]));

  return leagues.map((league) => {
    const members = memberships
      .filter((m) => m.league_id === league.id)
      .map((m) => ({
        pseudo: userById.get(m.user_id)?.pseudo ?? "?",
        isTest: userById.get(m.user_id)?.is_test ?? false,
      }));
    return { id: league.id, name: league.name, members, flag: leagueFlag(members), closed: Boolean(league.closed_at) };
  });
}
