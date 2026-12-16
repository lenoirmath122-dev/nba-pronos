import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeClient, type Call } from "@/lib/weeklyPopup/testSupabase";

vi.mock("server-only", () => ({}));

const { executeBroadcast, runEmailFallback } = await import("./run");

const BROADCAST = {
  id: "b1",
  kind: "relance" as const,
  title: "Titre",
  body: "Texte",
  email_body: null,
  url: "/play",
  target: { type: "all" as const },
  channels: "auto" as const,
  status: "sending",
  is_test: false,
};

const user = (id: string, reminders = true) => ({
  id,
  pseudo: id.toUpperCase(),
  notification_preference: "PUSH",
  email_news_enabled: false,
  email_reminders_enabled: reminders,
});

// a : appareil abonné ; b : sans appareil ; c : sans appareil, e-mails coupés.
function handler(alreadyReserved: boolean) {
  return (call: Call) => {
    if (call.table === "users") return { data: [user("a"), user("b"), user("c", false)] };
    if (call.table === "push_subscriptions" && call.op === "select") {
      return {
        data: [{ id: "s1", user_id: "a", endpoint: "https://x", p256dh_key: "k", auth_key: "k", last_seen_at: new Date().toISOString() }],
      };
    }
    if (call.table === "admin_broadcast_deliveries" && call.op === "upsert") {
      const rows = call.payload as { user_id: string; channel: string }[];
      return { data: alreadyReserved ? [] : rows.map((r) => ({ id: `${r.channel}-${r.user_id}`, user_id: r.user_id })) };
    }
    return { data: [] };
  };
}

function setup(alreadyReserved = false) {
  const { client, calls } = fakeClient(handler(alreadyReserved));
  const push = vi.fn().mockResolvedValue({ deadSubscriptionIds: [] });
  const emailBatch = vi.fn().mockResolvedValue([]);
  const addresses = async (ids: string[]) => new Map(ids.map((id) => [id, `${id}@x.fr`]));
  return { calls, push, emailBatch, deps: { client, push, emailBatch, addresses } };
}

beforeEach(() => {
  process.env.EMAIL_UNSUBSCRIBE_SECRET = "secret";
});

describe("executeBroadcast", () => {
  it("push à l'appareil abonné, e-mail aux autres, désinscrit ignoré", async () => {
    const { deps, push, emailBatch } = setup();
    const counts = await executeBroadcast(deps, BROADCAST);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1]).toMatchObject({ title: "Titre", url: "/play", deliveryId: expect.stringMatching(/^push-a\./) });
    expect(emailBatch).toHaveBeenCalledTimes(1);
    const items = emailBatch.mock.calls[0][0];
    expect(items.map((i: { email: { to: string } }) => i.email.to)).toEqual(["b@x.fr"]);
    expect(items[0].unsubscribe).toEqual({ userId: "b", scope: "reminders" });
    expect(counts.skipped_optout).toBe(1);
  });

  it("rejoué : livraisons déjà réservées, rien ne repart", async () => {
    const { deps, push, emailBatch } = setup(true);
    await executeBroadcast(deps, BROADCAST);
    expect(push).not.toHaveBeenCalled();
    expect(emailBatch).not.toHaveBeenCalled();
  });
});

describe("runEmailFallback", () => {
  it("désactivé : aucune lecture", async () => {
    const { deps, calls } = setup();
    expect(await runEmailFallback(deps, Date.now(), false)).toEqual({ emailed: 0, disabled: true });
    expect(calls).toHaveLength(0);
  });
});
