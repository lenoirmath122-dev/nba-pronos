import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatMessageEmail, notifHelpEmail } from "@/lib/email/templates";
import { fakeClient, hasFilter, type Call } from "@/lib/weeklyPopup/testSupabase";

vi.mock("server-only", () => ({}));

const { runNotifHelpWelcome, sendChatMessageEmail } = await import("./notifHelp");

// 15/12/2026 11h Paris (10h UTC) : la veille est le 14/12.
const NOW = Date.parse("2026-12-15T10:00:00Z");

const U = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  pseudo: id.toUpperCase(),
  email_results_enabled: true,
  email_reminders_enabled: false,
  ...over,
});

beforeEach(() => {
  process.env.EMAIL_UNSUBSCRIBE_SECRET = "secret";
});

describe("modèles", () => {
  it("notifHelpEmail : sujet, procédure iPhone et Android, désinscription", () => {
    const mail = notifHelpEmail({ pseudo: "Tom", appUrl: "https://panierballon.fr/home", unsubscribeUrl: "https://x/u" });
    expect(mail.subject).toBe("Ne rate plus un match sur Panier Ballon 🏀");
    expect(mail.text).toContain("Salut Tom !");
    expect(mail.text).toContain("Sur l'écran d'accueil");
    expect(mail.text).toContain("puis « Autoriser »");
    expect(mail.html).toContain("Ouvrir Panier Ballon");
    expect(mail.html).toContain("Me désinscrire");
  });

  it("chatMessageEmail : auteur, aperçu, lien du fil, échappement", () => {
    const mail = chatMessageEmail({
      pseudo: "Tom",
      authorPseudo: "<b>Max</b>",
      preview: "Salut <i>toi</i>",
      chatUrl: "https://panierballon.fr/chat?canal=dm-1",
      unsubscribeUrl: "https://x/u",
    });
    expect(mail.subject).toBe("Tu as un message dans le chat Panier Ballon 💬");
    expect(mail.html).not.toContain("<b>Max</b>");
    expect(mail.html).toContain("&lt;i&gt;toi&lt;/i&gt;");
    expect(mail.html).toContain("Lire le message");
    expect(mail.text).toContain("https://panierballon.fr/chat?canal=dm-1");
  });
});

function welcomeHandler(opts: { users?: unknown[]; push?: string[]; logged?: string[]; reserveError?: boolean } = {}) {
  return (call: Call) => {
    if (call.table === "users") return { data: opts.users ?? [U("a"), U("b"), U("c")] };
    if (call.table === "push_subscriptions") return { data: (opts.push ?? []).map((user_id) => ({ user_id })) };
    if (call.table === "notif_help_email_log") {
      if (call.op === "select") return { data: (opts.logged ?? []).map((user_id) => ({ user_id })) };
      if (call.op === "insert" && opts.reserveError) return { error: { message: "duplicate", code: "23505" } };
    }
    return { data: null };
  };
}

describe("runNotifHelpWelcome", () => {
  it("avant 9h Paris : rien, sauf force", async () => {
    const { client } = fakeClient(welcomeHandler());
    const early = Date.parse("2026-12-15T07:00:00Z");
    const r = await runNotifHelpWelcome(early, {}, { client, send: vi.fn(), address: async () => "a@b.fr" });
    expect(r.skipped).toBe("avant 9h (Paris)");
  });

  it("cible les ACTIVE inscrits la veille (Paris)", async () => {
    const { client, calls } = fakeClient(welcomeHandler());
    await runNotifHelpWelcome(NOW, {}, { client, send: vi.fn().mockResolvedValue("m"), address: async () => "a@b.fr" });
    const users = calls.find((c) => c.table === "users")!;
    expect(hasFilter(users, "eq", "status", "ACTIVE")).toBe(true);
    expect(hasFilter(users, "gte", "created_at", "2026-12-13T23:00:00.000Z")).toBe(true);
    expect(hasFilter(users, "lt", "created_at", "2026-12-14T23:00:00.000Z")).toBe(true);
  });

  it("exclut ceux qui ont un push, ceux déjà servis et ceux sans aucun mail activé", async () => {
    const { client } = fakeClient(
      welcomeHandler({
        users: [U("a"), U("b"), U("c"), U("d", { email_results_enabled: false }), U("e", { email_results_enabled: false, email_reminders_enabled: true })],
        push: ["a"],
        logged: ["b"],
      })
    );
    const send = vi.fn().mockResolvedValue("m1");
    const r = await runNotifHelpWelcome(NOW, {}, { client, send, address: async (id) => `${id}@b.fr` });
    expect(r).toMatchObject({ candidates: 2, sent: 2, failed: 0 });
    expect(send.mock.calls.map((c) => c[0].to)).toEqual(["c@b.fr", "e@b.fr"]);
    // Lien de désinscription : « reminders » quand seuls les rappels sont actifs.
    expect(send.mock.calls[0][1]).toEqual({ userId: "c", scope: "results" });
    expect(send.mock.calls[1][1]).toEqual({ userId: "e", scope: "reminders" });
  });

  it("réserve la ligne WELCOME avant d'envoyer et la supprime si l'envoi échoue", async () => {
    const { client, calls } = fakeClient(welcomeHandler({ users: [U("a")] }));
    const send = vi.fn().mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runNotifHelpWelcome(NOW, {}, { client, send, address: async () => "a@b.fr" });
    expect(r).toMatchObject({ sent: 0, failed: 1 });
    const ops = calls.filter((c) => c.table === "notif_help_email_log").map((c) => c.op);
    expect(ops).toEqual(["select", "insert", "delete"]);
  });

  it("ligne déjà réservée par un autre passage : pas d'envoi", async () => {
    const { client } = fakeClient(welcomeHandler({ users: [U("a")], reserveError: true }));
    const send = vi.fn();
    const r = await runNotifHelpWelcome(NOW, {}, { client, send, address: async () => "a@b.fr" });
    expect(send).not.toHaveBeenCalled();
    expect(r.sent).toBe(0);
  });

  it("dry-run : ni envoi ni journal", async () => {
    const { client, calls } = fakeClient(welcomeHandler({ users: [U("a")] }));
    const send = vi.fn();
    const r = await runNotifHelpWelcome(NOW, { dryRun: true }, { client, send, address: async () => "a@b.fr" });
    expect(send).not.toHaveBeenCalled();
    expect(r).toMatchObject({ dryRun: true, candidates: 1, sent: 1 });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("onlyUserId restreint la requête", async () => {
    const { client, calls } = fakeClient(welcomeHandler({ users: [] }));
    await runNotifHelpWelcome(NOW, { onlyUserId: "x" }, { client, send: vi.fn(), address: async () => null });
    expect(hasFilter(calls.find((c) => c.table === "users")!, "eq", "id", "x")).toBe(true);
  });
});

function chatHandler(opts: { user?: unknown; recent?: boolean } = {}) {
  return (call: Call) => {
    if (call.table === "users") return { data: "user" in opts ? opts.user : U("p") };
    if (call.table === "notif_help_email_log" && call.op === "select") return { data: opts.recent ? [{ id: "1" }] : [] };
    return { data: null };
  };
}
const CHAT = { recipientId: "p", authorPseudo: "Max", preview: "Yo", peerId: "p" };

describe("sendChatMessageEmail", () => {
  it("envoie et journalise un CHAT", async () => {
    const { client, calls } = fakeClient(chatHandler());
    const send = vi.fn().mockResolvedValue("m1");
    expect(await sendChatMessageEmail(CHAT, NOW, { client, send, address: async () => "p@b.fr" })).toBe(true);
    expect(send.mock.calls[0][0]).toMatchObject({ to: "p@b.fr", subject: "Tu as un message dans le chat Panier Ballon 💬" });
    expect(send.mock.calls[0][0].text).toContain("/chat?canal=dm-p");
    const insert = calls.find((c) => c.op === "insert")!;
    expect(insert.payload).toMatchObject({ user_id: "p", kind: "CHAT" });
  });

  it("déjà un mail CHAT dans les 24 h : rien", async () => {
    const { client, calls } = fakeClient(chatHandler({ recent: true }));
    const send = vi.fn();
    expect(await sendChatMessageEmail(CHAT, NOW, { client, send, address: async () => "p@b.fr" })).toBe(false);
    expect(send).not.toHaveBeenCalled();
    const lookup = calls.find((c) => c.table === "notif_help_email_log")!;
    expect(hasFilter(lookup, "gte", "sent_at", "2026-12-14T10:00:00.000Z")).toBe(true);
  });

  it("compte sans aucun mail activé ou inactif : rien", async () => {
    for (const user of [null, U("p", { email_results_enabled: false })]) {
      const { client } = fakeClient(chatHandler({ user }));
      const send = vi.fn();
      expect(await sendChatMessageEmail(CHAT, NOW, { client, send, address: async () => "p@b.fr" })).toBe(false);
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("échec d'envoi : ligne supprimée et erreur remontée à l'appelant", async () => {
    const { client, calls } = fakeClient(chatHandler());
    const send = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(sendChatMessageEmail(CHAT, NOW, { client, send, address: async () => "p@b.fr" })).rejects.toThrow("boom");
    expect(calls.at(-1)?.op).toBe("delete");
  });

  it("réponse de l'équipe : suit email_chat_enabled, désinscription « chat »", async () => {
    const reply = { ...CHAT, teamReply: true };
    // Résultats et rappels coupés, chat gardé : l'e-mail part.
    const on = fakeClient(chatHandler({ user: U("p", { email_results_enabled: false, email_chat_enabled: true }) }));
    const send = vi.fn().mockResolvedValue("m1");
    expect(await sendChatMessageEmail(reply, NOW, { client: on.client, send, address: async () => "p@b.fr" })).toBe(true);
    expect(send.mock.calls[0][1]).toEqual({ userId: "p", scope: "chat" });

    const off = fakeClient(chatHandler({ user: U("p", { email_chat_enabled: false }) }));
    const silent = vi.fn();
    expect(await sendChatMessageEmail(reply, NOW, { client: off.client, send: silent, address: async () => "p@b.fr" })).toBe(false);
    expect(silent).not.toHaveBeenCalled();
  });

  it("réponse de l'équipe : au plus un e-mail par 24 h", async () => {
    const { client } = fakeClient(chatHandler({ user: U("p", { email_chat_enabled: true }), recent: true }));
    const send = vi.fn();
    expect(await sendChatMessageEmail({ ...CHAT, teamReply: true }, NOW, { client, send, address: async () => "p@b.fr" })).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});
