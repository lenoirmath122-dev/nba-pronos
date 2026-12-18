import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeSupabase } from "./fakeSupabase";
import { alertAdminsAboutEdition, alertPayload, alertStateOf } from "./alert";
import { COMP, NOW_MS, RECAP_DATE, nightDb } from "./testDb";
import { STALE_GENERATING_MS } from "./generate";

const ok = { admins: 1, subscriptions: 1, dead: 0, ok: true };
function setup(rows: Record<string, unknown>[], opts: { nightJournal?: boolean } = {}) {
  const db = nightDb({ nightJournal: opts.nightJournal ?? true });
  db.night_journal_editions = rows.map((r, i) => ({ id: `e${i}`, competition_id: COMP, recap_date: RECAP_DATE, version: 1, generation_started_at: null, ...r }));
  const send = vi.fn(async () => ok);
  const client = fakeSupabase(db) as unknown as SupabaseClient;
  const run = (o: { generationFailed?: boolean } = {}) => alertAdminsAboutEdition(RECAP_DATE, NOW_MS, o, { client, send });
  return { db, send, run };
}

describe("alerte admin du Journal", () => {
  it("alertStateOf : bloquée, brouillon, génération périmée ; rien pour publiée, programmée, génération récente", () => {
    const at = (status: string, started: number | null) => alertStateOf({ status: status as never, generation_started_at: started === null ? null : new Date(started).toISOString() }, NOW_MS);
    expect(at("BLOCKED", null)).toBe("BLOCKED");
    expect(at("DRAFT", null)).toBe("DRAFT");
    expect(at("PUBLISHED", null)).toBeNull();
    expect(at("SCHEDULED", null)).toBeNull();
    expect(at("GENERATING", NOW_MS - 1000)).toBeNull();
    expect(at("GENERATING", NOW_MS - STALE_GENERATING_MS - 1)).toBe("STALE");
  });

  it("brouillon non publié à l'heure d'envoi : push aux admins vers /admin/journal, sans contenu de joueur", async () => {
    const { run, send, db } = setup([{ status: "DRAFT" }]);
    expect(await run()).toEqual({ sent: true, state: "DRAFT" });
    expect(send).toHaveBeenCalledTimes(1);
    const payload = (send.mock.calls[0] as unknown[])[0] as { title: string; body: string; url: string };
    expect(payload.url).toBe("/admin/journal");
    expect(payload.body).toContain("18/12");
    expect(db.night_journal_editions[0].admin_alert_state).toBe("DRAFT");
  });

  it("dédoublonnage : un second passage dans le même état n'alerte pas, un changement d'état réalerte", async () => {
    const { run, send, db } = setup([{ status: "BLOCKED" }]);
    expect(await run()).toMatchObject({ sent: true, state: "BLOCKED" });
    expect(await run()).toEqual({ sent: false, state: "BLOCKED" });
    expect(send).toHaveBeenCalledTimes(1);
    db.night_journal_editions[0].status = "DRAFT";
    expect(await run()).toMatchObject({ sent: true, state: "DRAFT" });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("édition publiée, programmée ou archivée : aucune alerte", async () => {
    for (const status of ["PUBLISHED", "SCHEDULED"]) {
      const { run, send } = setup([{ status }]);
      expect(await run()).toEqual({ sent: false, state: null });
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("génération en échec sans ligne : alerte « échec » ; sans échec ni ligne (nuit sans match) : rien", async () => {
    const failed = setup([]);
    expect(await failed.run({ generationFailed: true })).toEqual({ sent: true, state: "FAILED" });
    expect(alertPayload("FAILED", RECAP_DATE).title).toMatch(/échec/);
    const none = setup([]);
    expect(await none.run()).toEqual({ sent: false, state: null });
  });

  it("Journal éteint : aucune alerte", async () => {
    const { run, send } = setup([{ status: "DRAFT" }], { nightJournal: false });
    expect(await run()).toEqual({ sent: false, state: null });
    expect(send).not.toHaveBeenCalled();
  });

  it("aucun admin abonné : le tampon est retiré pour retenter, sans lever", async () => {
    const { db, send, run } = setup([{ status: "DRAFT" }]);
    send.mockResolvedValueOnce({ admins: 0, subscriptions: 0, dead: 0, ok: false });
    expect(await run()).toEqual({ sent: false, state: "DRAFT" });
    expect(db.night_journal_editions[0].admin_alert_state).toBeNull();
    expect(await run()).toMatchObject({ sent: true });
  });

  it("une panne ne lève jamais", async () => {
    const broken = { from: () => { throw new Error("boum"); } } as unknown as SupabaseClient;
    await expect(alertAdminsAboutEdition(RECAP_DATE, NOW_MS, {}, { client: broken, send: vi.fn() })).resolves.toEqual({ sent: false, state: null });
  });
});
