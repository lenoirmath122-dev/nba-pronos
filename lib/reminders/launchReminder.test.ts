import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeClient, type Call } from "@/lib/weeklyPopup/testSupabase";

vi.mock("server-only", () => ({}));

const { runLaunchReminder } = await import("./launchReminder");

const DAY = "2027-01-05";
const NINE = Date.parse("2027-01-05T08:00:00Z"); // 9h Paris

const LAUNCH = { enabled: true, date: DAY, title: "C'est <parti>", body: "Première ligne.\nhttps://ailleurs.example <b>x</b>" };
const content = (launch: object = LAUNCH) => ({
  popup: { enabled: false, title: "", body: "", button: "", href: "/play", startsOn: "", endsOn: "" },
  launch,
  presentation: "",
});

type World = { sent?: string[]; row?: unknown; reserveError?: string; competition?: boolean };

// a : push actif ; b : sans push, mails ok ; c : sans push, mails coupés.
function handler(world: World = {}) {
  return (call: Call) => {
    if (call.table === "competitions") return { data: world.competition === false ? null : { id: "c1" } };
    if (call.table === "competition_announcements") return { data: world.row === undefined ? { content: content() } : world.row };
    if (call.table === "users") {
      if (call.cols === "id") return { data: [{ id: "a" }] };
      return {
        data: ["a", "b", "c"].map((id) => ({ id, pseudo: id.toUpperCase(), email_reminders_enabled: id !== "c" })),
      };
    }
    if (call.table === "push_subscriptions" && call.op === "select") {
      return { data: [{ id: "s1", user_id: "a", endpoint: "https://x", p256dh_key: "k", auth_key: "k" }] };
    }
    if (call.table === "competition_launch_log") {
      if (call.op === "insert" && world.reserveError) return { error: { message: "refus", code: world.reserveError } };
      if (call.op === "select") return { data: (world.sent ?? []).map((user_id) => ({ user_id })) };
    }
    return { data: null };
  };
}

function setup(world?: World) {
  const { client, calls } = fakeClient(handler(world));
  const push = vi.fn().mockResolvedValue({ deadSubscriptionIds: [] });
  const email = vi.fn().mockResolvedValue("mail-1");
  return { calls, push, email, deps: { client, push, email, address: async (id: string) => `${id}@x.fr` } };
}

const writes = (calls: Call[], op: string) => calls.filter((c) => c.table === "competition_launch_log" && c.op === op);

beforeEach(() => {
  process.env.EMAIL_UNSUBSCRIBE_SECRET = "secret";
});

describe("runLaunchReminder", () => {
  it.each(["2027-01-04T08:00:00Z", "2027-01-05T07:59:00Z", "2027-01-05T11:00:00Z", "2027-01-06T08:00:00Z"])(
    "hors du créneau (%s) : rien",
    async (iso) => {
      const { deps, push, email, calls } = setup();
      expect((await runLaunchReminder(Date.parse(iso), {}, deps)).skipped).toContain("hors du créneau");
      expect(push).not.toHaveBeenCalled();
      expect(email).not.toHaveBeenCalled();
      expect(writes(calls, "insert")).toHaveLength(0);
    },
  );

  it.each([
    ["compétition sans ligne d'annonces", { row: null }],
    ["message désactivé", { row: { content: content({ ...LAUNCH, enabled: false }) } }],
    ["contenu vide", { row: { content: {} } }],
    ["aucune compétition active", { competition: false }],
  ])("%s : aucun envoi", async (_label, world) => {
    const { deps, push, email } = setup(world);
    expect((await runLaunchReminder(NINE, {}, deps)).skipped).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it("push si actif, sinon e-mail, e-mails coupés respectés, texte échappé, lien interne", async () => {
    const { deps, push, email } = setup();
    expect(await runLaunchReminder(NINE, {}, deps)).toEqual({ push: 1, email: 1, unreachable: 1, alreadySent: 0, failed: 0 });
    expect(push.mock.calls[0][1]).toEqual({ title: LAUNCH.title, body: LAUNCH.body, url: "/play" });
    const [mail, unsubscribe] = email.mock.calls[0];
    expect(mail.to).toBe("b@x.fr");
    expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(mail.html).not.toContain("<b>x</b>");
    expect(mail.html).not.toContain('href="https://ailleurs.example');
    expect(email.mock.calls[0][2]).toEqual({ idempotencyKey: "launch/c1/b" });
    expect(unsubscribe).toEqual({ userId: "b", scope: "reminders" });
  });

  it("second passage : déjà servis ignorés", async () => {
    const { deps, push, email } = setup({ sent: ["a", "b"] });
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ push: 0, email: 0, alreadySent: 2 });
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it("passage simultané (réservation refusée) : aucun envoi", async () => {
    const { deps, push, email } = setup({ reserveError: "23505" });
    await runLaunchReminder(NINE, {}, deps);
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it("réserve avant d'envoyer : un passage interrompu ne renvoie pas", async () => {
    const { deps, email, calls } = setup();
    email.mockImplementation(async () => {
      expect(writes(calls, "insert").length).toBeGreaterThan(0);
      return "mail-1";
    });
    await runLaunchReminder(NINE, {}, deps);
    expect(writes(calls, "delete")).toHaveLength(0);
  });

  it("abonnements tous morts : bascule sur l'e-mail avec la même réservation", async () => {
    const { deps, push, email, calls } = setup();
    push.mockResolvedValue({ deadSubscriptionIds: ["s1"] });
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ push: 0, email: 2 });
    expect(email.mock.calls.map(([mail]) => mail.to)).toEqual(["a@x.fr", "b@x.fr"]);
    expect(writes(calls, "insert")).toHaveLength(2);
  });

  it("échec d'envoi : réservation libérée, les autres continuent", async () => {
    const { deps, push, email, calls } = setup();
    push.mockRejectedValue(new Error("VAPID"));
    email.mockRejectedValue(new Error("Resend 500"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ failed: 2, push: 0, email: 0 });
    expect(writes(calls, "delete")).toHaveLength(2);
  });

  it("push en panne sur tous les appareils : réservation libérée", async () => {
    const { deps, push, calls } = setup();
    push.mockResolvedValue({ deadSubscriptionIds: [], failedCount: 1 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ push: 0, failed: 1 });
    expect(writes(calls, "delete")).toHaveLength(1);
  });

  it("panne à la réservation : compté en échec, pas en « déjà servi »", async () => {
    const { deps, email } = setup({ reserveError: "08006" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runLaunchReminder(NINE, {}, deps)).toMatchObject({ failed: 2 });
    expect(email).not.toHaveBeenCalled();
  });

  it("dry-run : compte sans écrire ni envoyer, même un autre jour", async () => {
    const { deps, push, email, calls } = setup();
    const result = await runLaunchReminder(Date.parse("2027-01-02T15:00:00Z"), { dryRun: true }, deps);
    expect(result).toMatchObject({ dryRun: true, push: 1, email: 1, unreachable: 1 });
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
    expect(calls.every((c) => c.op === "select")).toBe(true);
  });
});
