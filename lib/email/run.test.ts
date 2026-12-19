import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeClient, hasFilter, type Call, type Reply } from "@/lib/weeklyPopup/testSupabase";

vi.mock("server-only", () => ({}));

const sendEmail = vi.fn();
let handler: (call: Call) => Reply = () => ({ data: null });
const calls: Call[] = [];

vi.mock("@/lib/supabase/service", () => ({
  getServiceClient: () => {
    const { client } = fakeClient((call) => {
      calls.push(call);
      return handler(call);
    });
    return Object.assign(client as object, {
      auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@x.fr` } } }) } },
      rpc: async () => ({ data: [] }),
    });
  },
}));
vi.mock("@/lib/queries/teams", () => ({
  getAllTeams: async () => [
    { id: "t1", abbreviation: "BOS" },
    { id: "t2", abbreviation: "NYK" },
  ],
}));
const upcoming = { matches: [] as unknown[], predictedByUser: new Map<string, Set<string>>() };
vi.mock("@/lib/recaps/load", () => ({
  loadUpcomingMatches: async () => upcoming,
  loadCompetitionRecap: async () => ({ nightMatches: [] }),
}));
vi.mock("@/lib/recaps/build", () => ({
  personalRecap: (_recap: unknown, userId: string) =>
    userId === "a" || userId === "p"
      ? { played: true, pointsGained: 3, rank: 2, rankDelta: 1 }
      : { played: false, pointsGained: 0, rank: 5, rankDelta: 0 },
}));
vi.mock("@/lib/recaps/trashtalkFeed", () => ({ getTrashTalkArticles: async () => [] }));
vi.mock("./send", () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
  siteUrl: () => "https://panierballon.fr",
  unsubscribeUrl: (id: string, scope: string) => `https://panierballon.fr/u/${id}/${scope}`,
}));

const { runEmails, nightNotReadyReason, campaignUrl, journalEmailHold, JOURNAL_EMAIL_GRACE_MS } = await import("./run");

// Soir du 15/12/2026 : match à 22h Paris (21h UTC) → rappel dû de 20h à 20h45 Paris (19h00-19h45 UTC).
const EVENING = Date.parse("2026-12-15T19:10:00Z");
const MORNING = Date.parse("2026-12-15T09:30:00Z"); // 10h30 Paris

type Conf = {
  users?: { id: string; pseudo: string; recap_enabled?: boolean }[];
  push?: string[];
  logged?: string[];
  matchStatuses?: string[];
  unscored?: number;
};

function setup(conf: Conf = {}) {
  calls.length = 0;
  sendEmail.mockReset().mockResolvedValue("provider-1");
  upcoming.matches = [{ id: "m1", scheduledAt: "2026-12-15T21:00:00Z", homeTeamId: "t1", awayTeamId: "t2", isDaily: false }];
  upcoming.predictedByUser = new Map([["b", new Set(["m1"])]]);
  const users = conf.users ?? [
    { id: "a", pseudo: "Ana" },
    { id: "b", pseudo: "Bob" },
  ];
  handler = (call) => {
    if (call.table === "competitions") return { data: [{ id: "c1" }] };
    if (call.table === "users") return { data: users.map((u) => ({ recap_enabled: true, ...u })) };
    if (call.table === "push_subscriptions") return { data: (conf.push ?? []).map((user_id) => ({ user_id })) };
    if (call.table === "matches") return { data: (conf.matchStatuses ?? ["FINISHED"]).map((status, i) => ({ id: `n${i}`, status })) };
    if (call.table === "match_predictions") return { data: [], count: conf.unscored ?? 0 };
    if (call.table === "email_log") {
      if (call.op === "select") return { data: (conf.logged ?? []).map((user_id) => ({ user_id })) };
      return { data: null };
    }
    return { data: null };
  };
  // Les préférences « push » passent par users (notification_preference = PUSH) : id = ceux ayant un abonnement.
  const baseHandler = handler;
  handler = (call) => {
    if (call.table === "users" && hasFilter(call, "eq", "notification_preference", "PUSH")) {
      return { data: (conf.push ?? []).map((id) => ({ id })) };
    }
    return baseHandler(call);
  };
}

beforeEach(() => setup());

describe("rappel du soir (REMINDER)", () => {
  it("écrit à qui n'a pas pronostiqué, selon la préférence « rappels »", async () => {
    const r = await runEmails("REMINDER", EVENING);
    expect(r).toMatchObject({ candidates: 1, sent: 1, failed: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe("a@x.fr");
    expect(sendEmail.mock.calls[0][1]).toEqual({ userId: "a", scope: "reminders" });
    const users = calls.find((c) => c.table === "users")!;
    expect(hasFilter(users, "eq", "email_reminders_enabled", true)).toBe(true);
    const insert = calls.find((c) => c.table === "email_log" && c.op === "insert")!;
    expect(insert.payload).toMatchObject({ user_id: "a", kind: "REMINDER", ref_key: "2026-12-15", status: "RESERVED" });
  });

  it("le joueur au push actif ne reçoit rien (pas de doublon)", async () => {
    setup({ push: ["a"] });
    const r = await runEmails("REMINDER", EVENING);
    expect(r).toMatchObject({ candidates: 0, sent: 0, coveredByPush: 1 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("push inactif (préférence PUSH sans abonnement) : l'e-mail part", async () => {
    // hasActivePush exige préférence ET abonnement : ici préférence seule.
    setup();
    handler = ((previous) => (call: Call) => {
      if (call.table === "users" && hasFilter(call, "eq", "notification_preference", "PUSH")) return { data: [{ id: "a" }] };
      if (call.table === "push_subscriptions") return { data: [] };
      return previous(call);
    })(handler);
    const r = await runEmails("REMINDER", EVENING);
    expect(r.sent).toBe(1);
  });

  it("le second passage du tick n'envoie rien (déjà journalisé)", async () => {
    setup({ logged: ["a", "b"] });
    const r = await runEmails("REMINDER", EVENING);
    expect(r.sent).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("rien avant la cible ni après la fenêtre de 45 minutes", async () => {
    expect((await runEmails("REMINDER", Date.parse("2026-12-15T18:50:00Z"))).skipped).toMatch(/aucun rappel/);
    expect((await runEmails("REMINDER", Date.parse("2026-12-15T19:50:00Z"))).skipped).toMatch(/aucun rappel/);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("dry-run : calcule sans envoyer ni journaliser", async () => {
    const r = await runEmails("REMINDER", EVENING, { dryRun: true });
    expect(r).toMatchObject({ dryRun: true, sent: 1 });
    expect(r.preview?.[0]).toContain("BOS - NYK");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(calls.some((c) => c.table === "email_log" && c.op === "insert")).toBe(false);
  });

  it("échec d'envoi : la réservation est supprimée pour réessayer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockRejectedValue(new Error("Resend 401"));
    const r = await runEmails("REMINDER", EVENING);
    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(calls.some((c) => c.table === "email_log" && c.op === "delete")).toBe(true);
  });
});

describe("résultat du matin (RESULT)", () => {
  it("rien avant 9h ni à partir de 12h (Paris)", async () => {
    expect((await runEmails("RESULT", Date.parse("2026-12-15T07:30:00Z"))).skipped).toMatch(/9h-12h/);
    expect((await runEmails("RESULT", Date.parse("2026-12-15T11:00:00Z"))).skipped).toMatch(/9h-12h/);
  });

  it("calcul non terminé : on attend le tick suivant", async () => {
    setup({ unscored: 2 });
    expect((await runEmails("RESULT", MORNING)).skipped).toMatch(/calcul/);
    setup({ matchStatuses: ["FINISHED", "IN_PROGRESS"] });
    expect((await runEmails("RESULT", MORNING)).skipped).toMatch(/pas finis/);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("n'écrit qu'à qui a joué, avec la clé de la nuit", async () => {
    const r = await runEmails("RESULT", MORNING);
    expect(r).toMatchObject({ candidates: 1, sent: 1 });
    expect(sendEmail.mock.calls[0][0].to).toBe("a@x.fr");
    expect(sendEmail.mock.calls[0][0].subject).toBe("Tu as marqué 3 pts cette nuit 🏀");
    const users = calls.find((c) => c.table === "users")!;
    expect(hasFilter(users, "eq", "email_results_enabled", true)).toBe(true);
    const insert = calls.find((c) => c.table === "email_log" && c.op === "insert")!;
    expect(insert.payload).toMatchObject({ kind: "RESULT", ref_key: "2026-12-15", status: "RESERVED" });
  });

  it("push actif avec récap du matin : pas d'e-mail ; récap coupé : l'e-mail part", async () => {
    setup({ users: [{ id: "a", pseudo: "Ana" }, { id: "p", pseudo: "Paul", recap_enabled: false }], push: ["a", "p"] });
    const r = await runEmails("RESULT", MORNING);
    expect(r.coveredByPush).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe("p@x.fr");
  });

  it("le second passage n'envoie rien", async () => {
    setup({ logged: ["a"] });
    expect((await runEmails("RESULT", MORNING)).sent).toBe(0);
  });
});

describe("résultat du matin : attente du Journal de la nuit", () => {
  const sendMs = Date.parse("2026-12-18T09:00:00.000Z"); // 10h Paris
  const windowEndMs = Date.parse("2026-12-18T11:00:00.000Z"); // 12h Paris
  const hold = (journal: "off" | "pending" | "none" | "ready", nowMs: number, over: { sendMs?: number } = {}) =>
    journalEmailHold({ journal, nowMs, sendMs: over.sendMs ?? sendMs, windowEndMs });

  it("Journal éteint : jamais d'attente, l'e-mail part comme avant", () => {
    expect(hold("off", sendMs - 3_600_000)).toBeNull();
  });
  it("avant l'heure d'envoi du récap : l'e-mail attend, quel que soit l'état de l'édition", () => {
    expect(hold("ready", sendMs - 60_000)).toMatch(/attend/);
    expect(hold("pending", sendMs - 60_000)).toMatch(/attend/);
  });
  it("à l'heure d'envoi : parti si l'édition est publiée ou ne viendra pas ; attente brève si elle peut encore arriver", () => {
    expect(hold("ready", sendMs)).toBeNull();
    expect(hold("none", sendMs)).toBeNull();
    expect(hold("pending", sendMs + 60_000)).toMatch(/génération/);
    expect(hold("pending", sendMs + JOURNAL_EMAIL_GRACE_MS)).toBeNull(); // grâce épuisée : part sans lien
  });
  it("heure d'envoi hors de la plage de l'e-mail (ex. RECAP_SEND_HOUR ≥ 12) : pas d'attente, sinon il ne partirait jamais", () => {
    expect(hold("pending", sendMs - 3_600_000, { sendMs: windowEndMs })).toBeNull();
  });
});

describe("outils purs", () => {
  it("nightNotReadyReason", () => {
    expect(nightNotReadyReason(["FINISHED", "POSTPONED"], 0)).toBeNull();
    expect(nightNotReadyReason(["FINISHED", "SCHEDULED"], 0)).toMatch(/pas finis/);
    expect(nightNotReadyReason(["FINISHED"], 1)).toMatch(/calcul/);
  });

  it("liens profonds : utm, aucune donnée personnelle", () => {
    expect(campaignUrl("/play", "prono_reminder")).toBe(
      "https://panierballon.fr/play?utm_source=email&utm_medium=transactional&utm_campaign=prono_reminder"
    );
  });
});
