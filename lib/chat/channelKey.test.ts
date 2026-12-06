import { describe, expect, it } from "vitest";
import { channelKeyOfRow, chatScopeKey, directChannelKey } from "./channelKey";

describe("clés de canal du chat", () => {
  const peer = "5b39327a-0000-4000-8000-000000000000";

  it("donne la même clé pour une ligne et pour la portée correspondante", () => {
    expect(channelKeyOfRow({ scope_type: "GLOBAL", league_id: null, peer_id: null })).toBe(chatScopeKey({ type: "GLOBAL" }));
    expect(channelKeyOfRow({ scope_type: "LEAGUE", league_id: "l1", peer_id: null })).toBe(
      chatScopeKey({ type: "LEAGUE", leagueId: "l1" })
    );
    expect(channelKeyOfRow({ scope_type: "DIRECT", league_id: null, peer_id: peer })).toBe(
      chatScopeKey({ type: "DIRECT", peerId: peer })
    );
  });

  it("préfixe les fils privés par dm-", () => {
    expect(directChannelKey(peer)).toBe(`dm-${peer}`);
    expect(chatScopeKey({ type: "GLOBAL" })).toBe("general");
  });
});
