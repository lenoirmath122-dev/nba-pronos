import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ getServiceClient: () => { throw new Error("pas de base en test"); } }));

import { applyEditionTransition, planTransition, publishDueEditions } from "./publish";
import { fakeSupabase, type FakeDb } from "./fakeSupabase";

const NOW = Date.parse("2026-12-18T10:30:00.000Z");
const ADMIN = "a0000000-0000-4000-8000-0000000000ad";
const iso = (ms: number) => new Date(ms).toISOString();
const db = (status: string, over: Record<string, unknown> = {}): FakeDb => ({
  night_journal_editions: [{ id: "e1", competition_id: "c1", status, content: { schemaVersion: 1 }, publish_at: null, published_at: null, ...over }],
});

describe("planTransition", () => {
  it("publie un brouillon en traçant l'admin", () => {
    const p = planTransition("DRAFT", "publish", { nowMs: NOW, by: ADMIN });
    expect(p).toEqual({ ok: true, to: "PUBLISHED", patch: { status: "PUBLISHED", published_at: iso(NOW), published_by: ADMIN, publish_at: null } });
  });

  it("refuse une édition bloquée sans force, l'accepte avec", () => {
    expect(planTransition("BLOCKED", "publish", { nowMs: NOW, by: ADMIN }).ok).toBe(false);
    expect(planTransition("BLOCKED", "publish", { nowMs: NOW, by: ADMIN, force: true }).ok).toBe(true);
  });

  it("refuse les transitions hors table", () => {
    expect(planTransition("PUBLISHED", "publish", { nowMs: NOW, by: ADMIN }).ok).toBe(false);
    expect(planTransition("SUPERSEDED", "archive", { nowMs: NOW, by: ADMIN }).ok).toBe(false);
    expect(planTransition("DRAFT", "unpublish", { nowMs: NOW, by: ADMIN }).ok).toBe(false);
    expect(planTransition("GENERATING", "publish", { nowMs: NOW, by: ADMIN }).ok).toBe(false);
  });

  it("programme seulement dans le futur, avec une fin après le début", () => {
    expect(planTransition("DRAFT", "schedule", { nowMs: NOW, by: ADMIN }).ok).toBe(false);
    expect(planTransition("DRAFT", "schedule", { nowMs: NOW, by: ADMIN, publishAt: iso(NOW - 1) }).ok).toBe(false);
    expect(planTransition("DRAFT", "schedule", { nowMs: NOW, by: ADMIN, publishAt: iso(NOW + 3600e3), expiresAt: iso(NOW + 60e3) }).ok).toBe(false);
    expect(planTransition("DRAFT", "schedule", { nowMs: NOW, by: ADMIN, publishAt: iso(NOW + 3600e3) })).toMatchObject({ ok: true, to: "SCHEDULED" });
  });

  it("dépublier remet en brouillon sans date de publication", () => {
    expect(planTransition("PUBLISHED", "unpublish", { nowMs: NOW, by: ADMIN })).toEqual({ ok: true, to: "DRAFT", patch: { status: "DRAFT", published_at: null } });
  });
});

describe("applyEditionTransition", () => {
  it("écrit la transition", async () => {
    const d = db("DRAFT");
    const r = await applyEditionTransition("e1", "publish", { nowMs: NOW, by: ADMIN }, { client: fakeSupabase(d) as never });
    expect(r).toEqual({ ok: true, editionId: "e1", from: "DRAFT", to: "PUBLISHED" });
    expect(d.night_journal_editions[0]).toMatchObject({ status: "PUBLISHED", published_by: ADMIN });
  });

  it("refuse une édition sans contenu", async () => {
    const r = await applyEditionTransition("e1", "publish", { nowMs: NOW, by: ADMIN }, { client: fakeSupabase(db("DRAFT", { content: null })) as never });
    expect(r).toMatchObject({ ok: false, reason: "édition sans contenu" });
  });

  it("signale un conflit si le statut a changé entre lecture et écriture", async () => {
    const d = db("DRAFT");
    const client = fakeSupabase(d);
    const from = client.from.bind(client);
    let reads = 0;
    (client as { from: typeof from }).from = (t: string) => {
      const q = from(t);
      if (t === "night_journal_editions" && reads++ === 1) d.night_journal_editions[0].status = "ARCHIVED";
      return q;
    };
    const r = await applyEditionTransition("e1", "publish", { nowMs: NOW, by: ADMIN }, { client: client as never });
    expect(r).toMatchObject({ ok: false, conflict: true });
    expect(d.night_journal_editions[0].status).toBe("ARCHIVED");
  });

  it("ne lève pas sans base", async () => {
    const r = await applyEditionTransition("e1", "publish", { nowMs: NOW, by: ADMIN });
    expect(r.ok).toBe(false);
  });
});

describe("publishDueEditions", () => {
  it("publie les éditions programmées échues seulement", async () => {
    const d: FakeDb = {
      night_journal_editions: [
        { id: "due", competition_id: "c1", status: "SCHEDULED", content: {}, publish_at: iso(NOW - 60e3) },
        { id: "later", competition_id: "c1", status: "SCHEDULED", content: {}, publish_at: iso(NOW + 60e3) },
        { id: "draft", competition_id: "c1", status: "DRAFT", content: {}, publish_at: null },
      ],
    };
    const r = await publishDueEditions(NOW, { client: fakeSupabase(d) as never });
    expect(r).toEqual({ published: ["due"], errors: [] });
    expect(d.night_journal_editions.map((e) => e.status)).toEqual(["PUBLISHED", "SCHEDULED", "DRAFT"]);
    expect(d.night_journal_editions[0]).toMatchObject({ published_by: null, publish_at: null });
  });
});
