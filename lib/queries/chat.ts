import { getServerClient } from "@/lib/supabase/server";
import { channelKeyOfRow, type ChatScope } from "@/lib/chat/channelKey";

// Lecture du chat (SPEC_CHAT_V0_1.md, 27/08/2026) : 200 derniers messages du
// canal actif (pas de pagination en V0.1), RLS seule autorité côté portée
// (chat_messages_select — Général ouvert à tous, ligue réservée aux
// membres). Requête messages + requête users séparées puis jointure en
// mémoire par Map, même patron que getMyLeagues() (lib/queries/leagues.ts) —
// pas d'embed Supabase ailleurs dans ce projet.

const CHAT_HISTORY_LIMIT = 200;

export { chatScopeKey, directChannelKey, DIRECT_CHANNEL_PREFIX, type ChatScope } from "@/lib/chat/channelKey";

export type ChatMessage = {
  id: string;
  userId: string;
  pseudo: string;
  avatarUrl: string | null;
  isAdmin: boolean;
  body: string;
  createdAt: string;
  /** Une réaction par joueur et par message (chat_message_reactions). */
  reactions: ChatReaction[];
};

export type ChatReaction = { userId: string; emoji: string };

export type ChatRosterEntry = { id: string; pseudo: string; avatarUrl: string | null; isAdmin: boolean };

/** Trombinoscope complet (petit groupe d'amis, table `users` déjà lisible de
 *  tous — `users_select using (true)`) : sert à résoudre pseudo/avatar/admin
 *  d'un message reçu en direct par Realtime, qui ne porte que `user_id` (pas
 *  de jointure côté Realtime). Récupéré une fois au chargement de la page,
 *  passé en seed à ChatSubscriber. */
export async function getChatRoster(): Promise<ChatRosterEntry[]> {
  const supabase = await getServerClient();
  const { data } = await supabase.from("users").select("id, pseudo, avatar_url, role");
  return (data ?? []).map((u) => ({
    id: u.id as string,
    pseudo: u.pseudo as string,
    avatarUrl: u.avatar_url as string | null,
    isAdmin: u.role === "ADMIN",
  }));
}

export type MutedChannels = { generalMuted: boolean; mutedLeagueIds: Set<string> };

/** Sourdines du joueur courant (addendum SPEC_CHAT_V0_1.md, 27/08/2026) --
 *  RLS `chat_muted_channels_all` restreint déjà à `user_id = auth.uid()`,
 *  aucun filtre à ajouter ici. Absence de ligne = notifications actives
 *  (décision : activées par défaut, cette table ne stocke que les
 *  exceptions). */
export async function getMutedChannels(): Promise<MutedChannels> {
  const supabase = await getServerClient();
  const { data } = await supabase.from("chat_muted_channels").select("scope_type, league_id");
  const rows = (data ?? []) as { scope_type: string; league_id: string | null }[];
  return {
    generalMuted: rows.some((r) => r.scope_type === "GLOBAL"),
    mutedLeagueIds: new Set(rows.filter((r) => r.scope_type === "LEAGUE").map((r) => r.league_id as string)),
  };
}

/** Message récent d'un autre joueur, réduit à ce qu'il faut pour compter les
 *  non-lus côté client (lib/nav/chatSeen.ts). `channel` = "general" ou l'id
 *  de la ligue, même valeur que le paramètre `?canal=` de /chat. */
export type ChatActivity = { channel: string; createdAt: string };

// Au-delà, un message n'est plus compté comme non lu : évite qu'un appareil
// sans repère (nouveau téléphone, joueur qui n'a jamais ouvert le chat)
// affiche tout l'historique comme nouveau.
const CHAT_UNREAD_WINDOW_DAYS = 14;
const CHAT_UNREAD_LIMIT = 500;

/** Messages des autres joueurs sur les 14 derniers jours, tous canaux visibles
 *  confondus — RLS chat_messages_select restreint déjà aux canaux du joueur
 *  (Général + ses ligues). Ses propres messages ne comptent jamais. */
export async function getRecentChatActivity(): Promise<ChatActivity[]> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const since = new Date(Date.now() - CHAT_UNREAD_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from("chat_messages")
    .select("scope_type, league_id, peer_id, created_at")
    .neq("user_id", user.id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(CHAT_UNREAD_LIMIT);

  return (
    (data ?? []) as { scope_type: string; league_id: string | null; peer_id: string | null; created_at: string }[]
  ).map((row) => ({
    channel: channelKeyOfRow(row),
    createdAt: row.created_at,
  }));
}

/** Repère « lu » du joueur par canal (table chat_read_status, la source de
 *  vérité de la pastille — identique sur tous ses appareils). `userId` sert à
 *  filtrer l'abonnement Realtime de la TabBar. */
export type ChatReadStatus = { userId: string; seen: Record<string, string> } | null;

export async function getChatReadStatus(): Promise<ChatReadStatus> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase.from("chat_read_status").select("channel, last_read_at").eq("user_id", user.id);
  const seen: Record<string, string> = {};
  for (const row of (data ?? []) as { channel: string; last_read_at: string }[]) seen[row.channel] = row.last_read_at;
  return { userId: user.id, seen };
}

export async function getChatMessages(scope: ChatScope): Promise<ChatMessage[]> {
  const supabase = await getServerClient();

  let query = supabase
    .from("chat_messages")
    .select("id, user_id, body, created_at")
    .order("created_at", { ascending: false })
    .limit(CHAT_HISTORY_LIMIT);

  query =
    scope.type === "GLOBAL"
      ? query.eq("scope_type", "GLOBAL")
      : scope.type === "LEAGUE"
        ? query.eq("scope_type", "LEAGUE").eq("league_id", scope.leagueId)
        : query.eq("scope_type", "DIRECT").eq("peer_id", scope.peerId);

  const { data: rows } = await query;
  const messages = (rows ?? []) as { id: string; user_id: string; body: string; created_at: string }[];
  if (messages.length === 0) return [];

  const userIds = [...new Set(messages.map((m) => m.user_id))];
  const { data: userRows } = await supabase
    .from("users")
    .select("id, pseudo, avatar_url, role")
    .in("id", userIds);
  const userById = new Map(
    (userRows ?? []).map((u) => [u.id as string, u as { id: string; pseudo: string; avatar_url: string | null; role: string }])
  );

  const { data: reactionRows } = await supabase
    .from("chat_message_reactions")
    .select("message_id, user_id, emoji")
    .in("message_id", messages.map((m) => m.id));
  const reactionsByMessage = new Map<string, ChatReaction[]>();
  for (const r of (reactionRows ?? []) as { message_id: string; user_id: string; emoji: string }[]) {
    const list = reactionsByMessage.get(r.message_id) ?? [];
    list.push({ userId: r.user_id, emoji: r.emoji });
    reactionsByMessage.set(r.message_id, list);
  }

  // Le plus récent en dernier (ordre de lecture d'un chat), la requête
  // ci-dessus est DESC pour que .limit() garde les 200 DERNIERS et non les
  // 200 premiers de l'historique.
  return messages
    .slice()
    .reverse()
    .map((m) => {
      const author = userById.get(m.user_id);
      return {
        id: m.id,
        userId: m.user_id,
        pseudo: author?.pseudo ?? "Joueur",
        avatarUrl: author?.avatar_url ?? null,
        isAdmin: author?.role === "ADMIN",
        body: m.body,
        createdAt: m.created_at,
        reactions: reactionsByMessage.get(m.id) ?? [],
      };
    });
}

/** Dernier message visible (aperçu du chat sur l'Actualité, 13/11/2026). */
export type ChatPreviewMessage = {
  id: string;
  pseudo: string;
  avatarUrl: string | null;
  body: string;
  createdAt: string;
  /** Valeur de `?canal=` : "general", l'id de la ligue ou "dm-<joueur>". */
  channel: string;
  channelName: string;
};

/** Les `limit` derniers messages, tous canaux visibles confondus (RLS
 *  chat_messages_select : Général + les ligues du joueur), du plus récent au
 *  plus ancien. Deux petites requêtes de plus seulement s'il y a des messages. */
export async function getChatPreview(limit = 2): Promise<ChatPreviewMessage[]> {
  const supabase = await getServerClient();
  const { data } = await supabase
    .from("chat_messages")
    .select("id, user_id, body, created_at, scope_type, league_id, peer_id")
    .order("created_at", { ascending: false })
    .limit(limit);
  const rows = (data ?? []) as {
    id: string;
    user_id: string;
    body: string;
    created_at: string;
    scope_type: string;
    league_id: string | null;
    peer_id: string | null;
  }[];
  if (rows.length === 0) return [];

  const leagueIds = [...new Set(rows.map((row) => row.league_id).filter((id): id is string => id !== null))];
  const [{ data: userRows }, { data: leagueRows }] = await Promise.all([
    supabase.from("users").select("id, pseudo, avatar_url").in("id", [...new Set(rows.map((row) => row.user_id))]),
    leagueIds.length > 0
      ? supabase.from("leagues").select("id, name").in("id", leagueIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const userById = new Map(
    ((userRows ?? []) as { id: string; pseudo: string; avatar_url: string | null }[]).map((row) => [row.id, row])
  );
  const leagueName = new Map(((leagueRows ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name]));

  return rows.map((row) => {
    const author = userById.get(row.user_id);
    const isLeague = row.scope_type === "LEAGUE" && row.league_id !== null;
    const isDirect = row.scope_type === "DIRECT";
    return {
      id: row.id,
      pseudo: author?.pseudo ?? "Joueur",
      avatarUrl: author?.avatar_url ?? null,
      body: row.body,
      createdAt: row.created_at,
      channel: channelKeyOfRow(row),
      channelName: isDirect ? "Message privé" : isLeague ? (leagueName.get(row.league_id as string) ?? "Ligue") : "Général",
    };
  });
}

/** Fil privé listé dans le Chat : le joueur concerné et la date du dernier message. */
export type DirectThread = { peerId: string; lastMessageAt: string };

/** Fils privés visibles (RLS chat_messages_select) : tous pour un admin, au
 *  plus le sien pour un joueur. Du plus récent au plus ancien. */
export async function getDirectThreads(): Promise<DirectThread[]> {
  const supabase = await getServerClient();
  const { data } = await supabase
    .from("chat_messages")
    .select("peer_id, created_at")
    .eq("scope_type", "DIRECT")
    .order("created_at", { ascending: false })
    .limit(1000);
  const threads = new Map<string, string>();
  for (const row of (data ?? []) as { peer_id: string; created_at: string }[]) {
    if (!threads.has(row.peer_id)) threads.set(row.peer_id, row.created_at);
  }
  return [...threads].map(([peerId, lastMessageAt]) => ({ peerId, lastMessageAt }));
}

/** « Lu » de l'autre côté d'un fil privé (RPC dm_peer_read_at, réservée aux
 *  participants) : le joueur pour un admin, le max des admins pour le joueur.
 *  null si jamais lu. */
export async function getDirectPeerReadAt(peerId: string): Promise<string | null> {
  const supabase = await getServerClient();
  const { data } = await supabase.rpc("dm_peer_read_at", { p_peer: peerId });
  return (data as string | null) ?? null;
}
