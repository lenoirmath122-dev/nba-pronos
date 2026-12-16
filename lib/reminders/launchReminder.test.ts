import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeClient, type Call } from "@/lib/weeklyPopup/testSupabase";

vi.mock("server-only", () => ({}));

const { runLaunchReminder } = await import("./launchReminder");

const NINE = Date.parse("2026-12-17T08:00:00Z"); // 9h Paris
const FIRST = { id: "m1", home_team_id: "t1", away_team_id: "t2", scheduled_at: "2026-12-18T00:00:00+00:00" };

type World = { pushLog?: string[]; emailLog?: string[]; match?: object | null; reserveError?: boolean };

// a : push actif ; b : sans push, mails ok ; c : sans push, mails coupés.
function handler(world: World = {}) {
  return (call: Call) => {
    const conflict = { error: { message: "duplicate", code: "23505" } };
    if (call.table === "competitions") return { data: { id: "c1" } };
    if (call.table === "matches") return { data: world.match === null ? [] : [world.match ?? FIRST] };
    if (call.table === "teams") return { data: [{ id: "t1", abbreviation: "PHI" }, { id: "t2", abbreviation: "DAL" }] };
    if (call.table === "users") {
      if (call.cols === "id") return { data: [{ id: "a" }] };
      return {
        data: ["a", "b", "c"].map((id) => ({ id, pseudo: id.toUpperCase(), email_reminders_enabled: id !== "c" })),
      };
    }
    if (call.table === "push_subscriptions" && call.op === "select") {
      return { data: [{ id: "s1", user_id: "a", endpoint: "https://x", p256dh_key: "k", auth_key: "k" }] };
    }
    if (call.op === "insert" && world.reserveError) return conflict;
    if (call.table === "reminder_log" && call.op === "select") return { data: (world.pushLog ?? []).map((user_id) => ({ user_id })) };
    if (call.table === "email_log" && call.op === "select") return { data: (world.emailLog ?? []).map((user_id) => ({ user_id })) };
    return { data: null };
  };
}

function setup(world?: World) {
  const { client, calls } = fakeClient(handler(world));
  const push = vi.fn().mockResolvedValue({ deadSubscriptionIds: [] });
  const email = vi.fn().mockResolvedValue("mail-1");
  return { calls, push, email, deps: { client, push, email, address: async (id: string) => `${id}@x.fr` } };
}

beforeEach(() => {
  process.env.EMAIL_UNSUBSCRIBE_SECRET = "secret";
});

describe("runLaunchReminder", () => {
  it.each(["2026-12-16T15:00:00Z", "2026-12-17T07:59:00Z", "2026-12-17T11:00:00Z", "2027-12-17T08:00:00Z"])(
    "hors du créneau (%s) : rien",
    async (iso) => {
      const { deps, push, email, calls } = setup();
      expect((await runLaunchReminder(Date.parse(iso), {}, deps)).skipped).toContain("hors du créneau");
      expect(push).not.toHaveBeenCalled();
      expect(email).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);
    }
  );

  it("push si actif, sinon e-mail, et respecte les e-mails coupés", async () => {
    const { deps, push, email } = setup();
    expect(await runLaunchReminder(NINE, {}, deps)).toEqual({ push: 1, email: 1, unreachable: 1, alreadySent: 0, failed: 0 });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1]).toEqual({
      title: "La Christmas Cup commence ce soir 🎄🏀",
      body: "PHI - DAL à 1h cette nuit. Il est encore temps de faire tes pronos !",
      url: "/play",
    });
    expect(email).toHaveBeenCalledTimes(1);
    const [mail, unsubscribe] = email.mock.calls[0];
    expect(mail.to).toBe("b@x.fr");
    expect(mail.text).toContain("PHI - DAL, coup d'envoi à 1h cette nuit");
    expect(mail.text.toLowerCase()).not.toMatch(/\bpari/);
    expect(unsubscribe).toEqual({ userId: "b", scope: "reminders" });
  });

  it("second passage : déjà servis ignorés", async () => {
    const { deps, push, email } = setup({ pushLog: ["a"], emailLog: ["b"] });
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ push: 0, email: 0, alreadySent: 2 });
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it("passage simultané (réservation refusée) : aucun envoi", async () => {
    const { deps, push, email } = setup({ reserveError: true });
    await runLaunchReminder(NINE, {}, deps);
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it("abonnements tous morts : bascule sur l'e-mail", async () => {
    const { deps, push, email } = setup();
    push.mockResolvedValue({ deadSubscriptionIds: ["s1"] });
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ push: 0, email: 2 });
    expect(email.mock.calls.map(([mail]) => mail.to)).toEqual(["a@x.fr", "b@x.fr"]);
  });

  it("échec d'envoi : réservation libérée, les autres continuent", async () => {
    const { deps, push, email, calls } = setup();
    push.mockRejectedValue(new Error("VAPID"));
    email.mockRejectedValue(new Error("Resend 500"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ failed: 2, push: 0, email: 0 });
    expect(calls.filter((c) => c.op === "delete").map((c) => c.table)).toEqual(["reminder_log", "email_log"]);
  });

  it("dry-run : compte sans écrire ni envoyer, même hors créneau", async () => {
    const { deps, push, email, calls } = setup();
    const result = await runLaunchReminder(Date.parse("2026-12-16T15:00:00Z"), { dryRun: true }, deps);
    expect(result).toMatchObject({ dryRun: true, push: 1, email: 1, unreachable: 1 });
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
    expect(calls.every((c) => c.op === "select")).toBe(true);
  });

  it("pas de match la nuit du lancement : rien", async () => {
    for (const match of [null, { ...FIRST, scheduled_at: "2026-12-19T01:00:00+00:00" }]) {
      const { deps, push } = setup({ match });
      expect((await runLaunchReminder(NINE, {}, deps)).skipped).toContain("pas de match");
      expect(push).not.toHaveBeenCalled();
    }
  });
});
