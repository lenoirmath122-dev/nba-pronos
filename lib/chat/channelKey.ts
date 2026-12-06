// Clés de canal du chat, partagées serveur/client : "general", l'id de la
// ligue ou "dm-<joueur>" (fil privé admin ↔ joueur). Même valeur que le
// paramètre `?canal=` de /chat et que chat_read_status.channel.

export type ChatScope =
  | { type: "GLOBAL" }
  | { type: "LEAGUE"; leagueId: string }
  /** Fil privé admin ↔ joueur (migration 20261207090000) : `peerId` = le joueur. */
  | { type: "DIRECT"; peerId: string };

/** Clé de canal d'un fil privé (chat_read_status, `?canal=`). */
export const DIRECT_CHANNEL_PREFIX = "dm-";
export function directChannelKey(peerId: string): string {
  return `${DIRECT_CHANNEL_PREFIX}${peerId}`;
}

/** Clé de canal d'une ligne chat_messages : "general", l'id de la ligue ou "dm-<joueur>". */
export function channelKeyOfRow(row: { scope_type: string; league_id: string | null; peer_id: string | null }): string {
  if (row.scope_type === "LEAGUE" && row.league_id) return row.league_id;
  if (row.scope_type === "DIRECT" && row.peer_id) return directChannelKey(row.peer_id);
  return "general";
}

export function chatScopeKey(scope: ChatScope): string {
  if (scope.type === "LEAGUE") return scope.leagueId;
  if (scope.type === "DIRECT") return directChannelKey(scope.peerId);
  return "general";
}
