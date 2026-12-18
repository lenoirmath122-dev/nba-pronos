import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeDb } from "@/lib/nightJournal/fakeSupabase";
import { COMP, NOW_MS, RECAP_DATE, U1, U2, U3, nightDb } from "@/lib/nightJournal/testDb";

// runRecaps (push du matin) avec et sans édition publiée du Journal de la nuit.
let db: FakeDb;
const sent: { title: string; body: string; url: string; userId?: string }[] = [];

vi.mock("@/lib/supabase/service", () => ({ getServiceClient: () => fakeSupabase(db) }));
vi.mock("@/lib/push/send", () => ({
  sendPushToSubscriptions: vi.fn(async (subs: { user_id: string }[], payload: { title: string; body: string; url: string }) => {
    sent.push({ ...payload, userId: subs[0]?.user_id });
    return { deadSubscriptionIds: [] };
  }),
}));
vi.mock("@/lib/queries/teams", () => ({ getAllTeams: async () => [] }));
vi.mock("./trashtalkFeed", () => ({ getTrashTalkArticles: async () => [] }));
vi.mock("./access", () => ({ canReceiveRecap: () => true }));
vi.mock("./load", () => ({
  loadCompetitionRecap: async () => ({ hasActivity: true, nightMatches: [], topScorers: [] }),
  loadUpcomingMatches: async () => ({ matches: [{ id: "m9", scheduledAt: "2026-12-19T01:00:00.000Z", homeTeamId: "A", awayTeamId: "B", isDaily: false }], predictedByUser: new Map() }),
}));
vi.mock("./build", () => ({
  personalRecap: (_r: unknown, userId: string) => ({ userId, played: userId !== U3, pointsGained: userId === U1 ? 13 : 0, rank: 2, rankDelta: 1 }),
}));

import { runRecaps } from "./sendRecaps";

const edition = (over: Record<string, unknown> = {}) => ({
  id: "e1",
  competition_id: COMP,
  recap_date: RECAP_DATE,
  version: 1,
  status: "PUBLISHED",
  expires_at: null,
  content: { league: { titre: "Une nuit de feu" } },
  ...over,
});

beforeEach(() => {
  process.env.NIGHT_JOURNAL_ENABLED = "1";
  sent.length = 0;
  db = nightDb();
  db.competitions[0].type = "NBA_CUP";
  for (const id of [U1, U2, U3]) {
    const user = db.users.find((u) => u.id === id)!;
    Object.assign(user, { notification_preference: "PUSH", recap_enabled: true });
    (db.push_subscriptions ??= []).push({ id: `s-${id}`, user_id: id, endpoint: "https://e", p256dh_key: "k", auth_key: "a" });
  }
  db.recap_log = [];
});
afterEach(() => {
  delete process.env.NIGHT_JOURNAL_ENABLED;
});

describe("runRecaps et le Journal de la nuit", () => {
  it("édition PUBLISHED : le push renvoie vers le Journal (titre perso ou ligue, lien profond « push »), récap habituel à la suite", async () => {
    db.night_journal_editions = [edition()];
    db.night_journal_user_editions = [{ edition_id: "e1", user_id: U1, content: { editorial: { titre: "Ta nuit en or" } } }];
    const res = await runRecaps(NOW_MS);
    expect(res).toMatchObject({ kind: "DAILY", notified: 3, journalLinked: 3 });
    const byUser = Object.fromEntries(sent.map((s) => [s.userId, s]));
    expect(byUser[U1]).toMatchObject({ title: "Le Journal de la nuit", url: "/home?journal=push" });
    expect(byUser[U1].body.startsWith("Ta nuit en or · Cette nuit : +13 pts")).toBe(true);
    expect(byUser[U2].body.startsWith("Une nuit de feu")).toBe(true);
    expect(byUser[U3]).toMatchObject({ url: "/home?journal=push" }); // n'a pas joué : le Journal de la ligue lui parle quand même
    expect(db.recap_log).toHaveLength(3);
  });

  it("brouillon, bloquée ou absente : le récap est celui d'avant, sans lien", async () => {
    for (const rows of [[edition({ status: "DRAFT" })], [edition({ status: "BLOCKED" })], []]) {
      sent.length = 0;
      db.recap_log = [];
      db.night_journal_editions = rows;
      const res = await runRecaps(NOW_MS);
      expect(res.journalLinked).toBeUndefined();
      expect(sent.every((s) => s.title === "Ton récap du matin" && s.url === "/home#recap")).toBe(true);
    }
  });

  it("Journal éteint (variable ou compétition) : récap inchangé", async () => {
    db.night_journal_editions = [edition()];
    delete process.env.NIGHT_JOURNAL_ENABLED;
    await runRecaps(NOW_MS);
    expect(sent.every((s) => s.url === "/home#recap")).toBe(true);
    sent.length = 0;
    db.recap_log = [];
    process.env.NIGHT_JOURNAL_ENABLED = "1";
    db.competitions[0].night_journal = false;
    await runRecaps(NOW_MS);
    expect(sent.every((s) => s.url === "/home#recap")).toBe(true);
  });

  it("recap_enabled ne gouverne que la notification : un joueur qui l'a coupé ne reçoit rien (la popup lui reste visible)", async () => {
    db.night_journal_editions = [edition()];
    db.users.find((u) => u.id === U2)!.recap_enabled = false;
    const res = await runRecaps(NOW_MS);
    expect(res.notified).toBe(2);
    expect(sent.map((s) => s.userId).sort()).toEqual([U1, U3].sort());
  });

  it("pas de doublon : le second passage (rattrapage) ne renvoie rien (recap_log)", async () => {
    db.night_journal_editions = [edition()];
    await runRecaps(NOW_MS);
    sent.length = 0;
    expect(await runRecaps(NOW_MS + 3_600_000)).toMatchObject({ notified: 0, candidates: 0 });
    expect(sent).toHaveLength(0);
  });

  it("une panne de lecture du Journal ne bloque pas le récap", async () => {
    // Édition illisible : la lecture lève, le récap part sans lien.
    Object.defineProperty(db, "night_journal_editions", { get() { throw new Error("lecture KO"); }, configurable: true });
    const res = await runRecaps(NOW_MS);
    expect(res.notified).toBe(3);
    expect(sent.every((s) => s.url === "/home#recap")).toBe(true);
  });
});
