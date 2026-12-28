import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeClient, hasFilter, type Call } from "@/lib/weeklyPopup/testSupabase";

// Destinataires d'un message privé : qui reçoit le push, qui reçoit l'e-mail.

const sendChatMessageEmail = vi.fn(async () => true);
const sendPushToSubscriptions = vi.fn(async () => ({ deadSubscriptionIds: [] as string[] }));
const getServiceClient = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/email/notifHelp", () => ({ sendChatMessageEmail }));
vi.mock("@/lib/push/send", () => ({ sendPushToSubscriptions }));
vi.mock("@/lib/supabase/service", () => ({ getServiceClient }));

const { notifyNewChatMessage } = await import("./notifyChatMessage");

const TEAM_REPLY = {
  scopeType: "DIRECT" as const,
  leagueId: null,
  peerId: "joueur",
  authorId: "admin",
  authorPseudo: "Math",
  channelLabel: "Message privé",
  body: "Salut",
};
const FROM_PLAYER = { ...TEAM_REPLY, authorId: "joueur", authorPseudo: "Tom" };

function setup(users: unknown[], subscribed: string[] = []) {
  const { client, calls } = fakeClient((call: Call) => {
    if (call.table === "users") return { data: users };
    if (call.table === "push_subscriptions") return { data: subscribed.map((id) => ({ id: `s-${id}`, user_id: id })) };
    return { data: null };
  });
  getServiceClient.mockReturnValue(client);
  return calls;
}

const peer = (notification_preference: string, email_chat_enabled: boolean) => [
  { id: "joueur", notification_preference, email_chat_enabled },
];

const emailed = () => (sendChatMessageEmail.mock.calls as unknown as [{ recipientId: string }][]).map((c) => c[0]);

beforeEach(() => vi.clearAllMocks());

describe("réponse de l'équipe", () => {
  it("push actif et abonné : push seulement", async () => {
    setup(peer("PUSH", true), ["joueur"]);
    await notifyNewChatMessage(TEAM_REPLY);
    expect(sendPushToSubscriptions).toHaveBeenCalledOnce();
    expect(sendChatMessageEmail).not.toHaveBeenCalled();
  });

  it("abonnement mort : supprimé, et l'e-mail part", async () => {
    const calls = setup(peer("PUSH", true), ["joueur"]);
    sendPushToSubscriptions.mockResolvedValueOnce({ deadSubscriptionIds: ["s-joueur"] });
    await notifyNewChatMessage(TEAM_REPLY);
    expect(calls.some((c) => c.table === "push_subscriptions" && c.op === "delete")).toBe(true);
    expect(emailed()).toHaveLength(1);
  });

  it("préférence PUSH sans abonnement : e-mail « équipe »", async () => {
    setup(peer("PUSH", true));
    await notifyNewChatMessage(TEAM_REPLY);
    expect(emailed()).toEqual([expect.objectContaining({ recipientId: "joueur", teamReply: true })]);
  });

  it("autre préférence : e-mail, sans push même avec un ancien abonnement", async () => {
    const calls = setup(peer("NONE", true), ["joueur"]);
    await notifyNewChatMessage(TEAM_REPLY);
    expect(sendPushToSubscriptions).not.toHaveBeenCalled();
    expect(calls.some((c) => c.table === "push_subscriptions")).toBe(false);
    expect(emailed()).toHaveLength(1);
  });

  it("e-mails du chat coupés : aucun e-mail, quelle que soit la préférence", async () => {
    for (const preference of ["PUSH", "NONE"]) {
      setup(peer(preference, false));
      await notifyNewChatMessage(TEAM_REPLY);
    }
    expect(sendChatMessageEmail).not.toHaveBeenCalled();
  });

  it("ne vise que le joueur du fil, compte actif", async () => {
    const calls = setup(peer("NONE", true));
    await notifyNewChatMessage(TEAM_REPLY);
    const users = calls.find((c) => c.table === "users")!;
    expect(hasFilter(users, "eq", "id", "joueur")).toBe(true);
    expect(hasFilter(users, "eq", "status", "ACTIVE")).toBe(true);
  });
});

describe("message d'un joueur", () => {
  it("prévient tous les admins actifs : push aux abonnés, e-mail aux autres", async () => {
    const calls = setup([{ id: "admin1" }, { id: "admin2" }], ["admin1"]);
    await notifyNewChatMessage(FROM_PLAYER);
    const users = calls.find((c) => c.table === "users")!;
    expect(hasFilter(users, "eq", "role", "ADMIN")).toBe(true);
    expect(sendPushToSubscriptions).toHaveBeenCalledOnce();
    expect(emailed()).toEqual([expect.objectContaining({ recipientId: "admin2", teamReply: false })]);
  });
});
