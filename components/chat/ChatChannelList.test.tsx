// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/lib/queries/chat", () => ({ directChannelKey: (peerId: string) => `dm-${peerId}` }));
vi.mock("@/lib/nav/chatSeen", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/nav/chatSeen")>();
  return {
    ...actual,
    useUnreadChatCounts: (activity: Parameters<typeof actual.countUnreadByChannel>[0]) =>
      actual.countUnreadByChannel(activity, {}),
  };
});
vi.mock("./ChatNotificationToggle", () => ({ ChatNotificationToggle: () => null }));
vi.mock("./CreateLeagueCard", () => ({ CreateLeagueCard: () => null }));
vi.mock("@/components/invite/InviteFriend", () => ({ InviteFriend: () => null }));

const { ChatChannelList } = await import("./ChatChannelList");

afterEach(cleanup);

const at = "2026-12-31T10:00:00Z";
const base = {
  myLeagues: [],
  muted: { generalMuted: false, mutedLeagueIds: new Set<string>() },
  invitableLeagues: [],
  showTeamEntry: false,
};

describe("ChatChannelList", () => {
  it("admin : Général en premier, fils privés repliés avec le total des non-lus", () => {
    const { container } = render(
      <ChatChannelList
        {...base}
        directThreads={[
          { peerId: "a", label: "Alice", avatarUrl: null },
          { peerId: "b", label: "Bob", avatarUrl: null },
        ]}
        newDirectCandidates={[{ id: "c", pseudo: "Chloé" }]}
        activity={[
          { channel: "dm-a", createdAt: at },
          { channel: "dm-b", createdAt: at },
          { channel: "dm-b", createdAt: at },
          { channel: "general", createdAt: at },
        ]}
      />
    );
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/chat?canal=general");
    const group = container.querySelector("details")!;
    expect(group.open).toBe(false);
    expect(group.querySelector("summary")?.textContent).toContain("3 messages non lus");
    expect(group.contains(screen.getByText("Alice"))).toBe(true);
    expect(group.contains(screen.getByLabelText("Joueur à qui écrire en privé"))).toBe(true);
  });

  it("joueur : son fil avec l'équipe reste une ligne simple, sous Général", () => {
    const { container } = render(
      <ChatChannelList
        {...base}
        directThreads={[{ peerId: "me", label: "Équipe Panier Ballon", avatarUrl: null }]}
        activity={[]}
      />
    );
    expect(container.querySelector("details")).toBeNull();
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/chat?canal=general",
      "/chat?canal=dm-me",
    ]);
  });
});
