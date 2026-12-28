import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeClient, hasFilter, type Call } from "@/lib/weeklyPopup/testSupabase";
import { betDifficultyPoints } from "@/lib/scoring/engine";

// Qui reçoit la notif de décision, avec quel lien, et quand elle ne part pas.

const sendPushToSubscriptions = vi.fn(async () => ({ deadSubscriptionIds: [] as string[] }));
const getServiceClient = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/push/send", () => ({ sendPushToSubscriptions, ttlUntil: () => 60 }));
vi.mock("@/lib/supabase/service", () => ({ getServiceClient }));

const { notifyBetDecision } = await import("./notifyBetDecision");

const future = () => new Date(Date.now() + 3_600_000).toISOString();
const past = () => new Date(Date.now() - 3_600_000).toISOString();

const BET = {
  user_id: "joueur",
  competition_id: "c1",
  description: "Brunson marque 30 pts",
  scope: "MATCH",
  match_id: "m1",
  series_id: "s1",
  status: "VALIDATED",
  validated_difficulty: 3,
  refusal_reason: null as string | null,
};

type Options = { bet?: Partial<typeof BET>; kickoff?: string; push?: boolean; reopened?: boolean };

function setup({ bet = {}, kickoff = future(), push = true, reopened = false }: Options = {}) {
  const { client, calls } = fakeClient((call: Call) => {
    switch (call.table) {
      case "bets":
        return { data: { ...BET, ...bet } };
      case "matches":
        return { data: [{ id: "m1", series_id: "s1", scheduled_at: kickoff }] };
      case "users":
        return { data: push ? { id: "joueur" } : null };
      case "push_subscriptions":
        return { data: call.op === "select" ? [{ id: "sub1", user_id: "joueur" }] : null };
      case "competitions":
        return { data: { type: "DAILY_MATCH" } };
      case "bet_reopenings":
        return { data: reopened ? { id: "r1" } : null };
      default:
        return { data: null };
    }
  });
  getServiceClient.mockReturnValue(client);
  return calls;
}

const sent = () =>
  (sendPushToSubscriptions.mock.calls as unknown as [unknown, { title: string; body: string; url: string }][])[0][1];

beforeEach(() => vi.clearAllMocks());

describe("notifyBetDecision", () => {
  it("pari validé : points du barème de la compétition et lien vers le match", async () => {
    const calls = setup();
    await notifyBetDecision("b1", "VALIDATED");
    expect(sent().title).toBe(`Ton prono perso vaut ${betDifficultyPoints("DAILY_MATCH")[3]} pts`);
    expect(sent().body).toContain("Modifiable une fois");
    expect(sent().url).toBe("/play#match-m1");
    const users = calls.find((c) => c.table === "users")!;
    expect(hasFilter(users, "eq", "notification_preference", "PUSH")).toBe(true);
    expect(hasFilter(users, "eq", "id", "joueur")).toBe(true);
  });

  it("modification déjà utilisée : ne la propose plus", async () => {
    setup({ reopened: true });
    await notifyBetDecision("b1", "VALIDATED");
    expect(sent().body).not.toContain("Modifiable");
  });

  it("refus : motif de l'admin", async () => {
    setup({ bet: { status: "REJECTED", refusal_reason: "Trop vague" } });
    await notifyBetDecision("b1", "REJECTED");
    expect(sent()).toMatchObject({ title: "Prono perso refusé", body: "« Brunson marque 30 pts » : Trop vague" });
  });

  it("match commencé : lien vers Résultats, rien pour un niveau corrigé", async () => {
    setup({ kickoff: past() });
    await notifyBetDecision("b1", "VALIDATED");
    expect(sent().url).toBe("/play/results#match-m1");
    sendPushToSubscriptions.mockClear();
    await notifyBetDecision("b1", "REVALUED", { onlyBeforeKickoff: true });
    expect(sendPushToSubscriptions).not.toHaveBeenCalled();
  });

  it("pari de série : lien vers le bracket", async () => {
    setup({ bet: { scope: "SERIES", match_id: null as never } });
    await notifyBetDecision("b1", "VALIDATED");
    expect(sent().url).toBe("/bracket#series-s1");
  });

  it("ne part pas sans push, ni si le pari a changé entre-temps", async () => {
    setup({ push: false });
    await notifyBetDecision("b1", "VALIDATED");
    setup({ bet: { status: "DRAFT" } });
    await notifyBetDecision("b1", "VALIDATED");
    expect(sendPushToSubscriptions).not.toHaveBeenCalled();
  });

  it("supprime un appareil mort et n'échoue jamais", async () => {
    const calls = setup();
    sendPushToSubscriptions.mockResolvedValueOnce({ deadSubscriptionIds: ["sub1"] });
    await notifyBetDecision("b1", "VALIDATED");
    expect(calls.some((c) => c.table === "push_subscriptions" && c.op === "delete")).toBe(true);

    vi.spyOn(console, "error").mockImplementation(() => {});
    getServiceClient.mockImplementation(() => {
      throw new Error("panne");
    });
    await expect(notifyBetDecision("b1", "VALIDATED")).resolves.toBeUndefined();
  });
});
