import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeDb } from "@/lib/nightJournal/fakeSupabase";
import { testContent, U1, U2 } from "@/lib/nightJournal/admin/testContent";

// Actions admin du Journal : session admin moquée, base simulée en mémoire
// (fakeSupabase), génération moquée (aucun appel IA).

vi.mock("server-only", () => ({}));
let signedIn = true;
let isAdmin = true;
vi.mock("@/lib/supabase/server", () => ({
  getServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: "admin-1" } : null } }) },
    rpc: async () => ({ data: isAdmin }),
  }),
}));
let db: FakeDb = {};
vi.mock("@/lib/supabase/service", () => ({ getServiceClient: () => fakeSupabase(db) }));
const audit = vi.fn();
vi.mock("@/lib/actions/audit", () => ({ logAdminAction: (...a: unknown[]) => audit(...a) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const generate = vi.fn();
vi.mock("@/lib/nightJournal/generate", () => ({
  generateNightJournal: (...a: unknown[]) => generate(...a),
  parseNightJournalSettings: (raw: unknown) => ({ autoPublish: (raw as { autoPublish?: unknown } | null)?.autoPublish === true }),
}));

import { regenerateNightJournal, saveNightJournalEdit, saveNightJournalSettings, transitionNightJournalEdition } from "./admin-night-journal";

const iso = (ms: number) => new Date(ms).toISOString();

function seed(status: string, over: Record<string, unknown> = {}): FakeDb {
  return {
    competitions: [{ id: "c1", name: "Christmas Cup", status: "ACTIVE", night_journal: false, theme_key: "default", night_journal_settings: { autoPublish: false, alertMail: true } }],
    users: [
      { id: U1, pseudo: "Maxime", status: "ACTIVE", popup_mentions_opt_out: false },
      { id: U2, pseudo: "Laurie", status: "ACTIVE", popup_mentions_opt_out: false },
    ],
    night_journal_editions: [
      { id: "e1", competition_id: "c1", recap_date: "2026-12-18", version: 1, status, content: testContent(), generated_content: testContent(), warnings: [], updated_at: "2026-12-18T09:00:00.000Z", publish_at: null, published_at: null, ...over },
    ],
  };
}

beforeEach(() => {
  signedIn = true;
  isAdmin = true;
  audit.mockReset();
  generate.mockReset();
  db = seed("DRAFT");
});

describe("garde admin", () => {
  it("refuse un visiteur et un non-admin, sans rien écrire", async () => {
    signedIn = false;
    expect(await saveNightJournalEdit("e1", { titre: "x" })).toEqual({ success: false, error: "Tu dois être connecté." });
    signedIn = true;
    isAdmin = false;
    expect(await transitionNightJournalEdition("e1", "publish")).toEqual({ success: false, error: "Réservé aux admins." });
    expect(await regenerateNightJournal("e1", true)).toMatchObject({ success: false, error: "Réservé aux admins." });
    expect(await saveNightJournalSettings({ enabled: true })).toMatchObject({ success: false });
    expect(db.night_journal_editions[0].status).toBe("DRAFT");
    expect(generate).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("saveNightJournalEdit", () => {
  it("écrit dans content (jamais generated_content), verrouille et audite", async () => {
    const r = await saveNightJournalEdit("e1", { titre: "Grande nuit pour @Maxime" });
    expect(r.success).toBe(true);
    const row = db.night_journal_editions[0];
    expect(row.content.league.titre).toBe(`Grande nuit pour {{u:${U1}}}`);
    expect(row.content.league.lockedFields).toEqual(["titre"]);
    expect(row.content.league.source).toBe("manual");
    expect(row.generated_content).toEqual(testContent());
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "NIGHT_JOURNAL_EDIT", targetId: "e1", after: { changed: ["titre"], status: "DRAFT" } }));
  });

  it("retouche → rubrique verrouillée, les autres libres", async () => {
    await saveNightJournalEdit("e1", { sections: [{ id: "le_presque", chute: "Aïe." }] });
    const [mvp, presque] = db.night_journal_editions[0].content.league.sections;
    expect(presque).toMatchObject({ locked: true, source: "manual", chute: "Aïe." });
    expect(mvp.locked).toBe(false);
  });

  it("refuse une édition remplacée, archivée ou en cours de génération", async () => {
    for (const s of ["SUPERSEDED", "ARCHIVED", "GENERATING"]) {
      db = seed(s);
      expect((await saveNightJournalEdit("e1", { titre: "x" })).success).toBe(false);
    }
  });

  it("refuse un texte invalide sans rien écrire", async () => {
    const r = await saveNightJournalEdit("e1", { titre: "" });
    expect(r).toMatchObject({ success: false });
    expect(db.night_journal_editions[0].content).toEqual(testContent());
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("transitionNightJournalEdition", () => {
  it("publie avec fin d'affichage facultative et trace l'admin", async () => {
    const end = iso(Date.now() + 86_400_000);
    const r = await transitionNightJournalEdition("e1", "publish", { expiresAt: end });
    expect(r).toMatchObject({ success: true });
    expect(db.night_journal_editions[0]).toMatchObject({ status: "PUBLISHED", published_by: "admin-1", expires_at: end });
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "NIGHT_JOURNAL_PUBLISH", before: { status: "DRAFT" } }));
  });

  it("refuse une édition bloquée sans force, l'accepte avec", async () => {
    db = seed("BLOCKED");
    expect((await transitionNightJournalEdition("e1", "publish")).success).toBe(false);
    expect(db.night_journal_editions[0].status).toBe("BLOCKED");
    expect((await transitionNightJournalEdition("e1", "publish", { force: true })).success).toBe(true);
    expect(db.night_journal_editions[0].status).toBe("PUBLISHED");
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ after: expect.objectContaining({ forced: true }) }));
  });

  it("programme, déprogramme, dépublie, archive", async () => {
    const at = iso(Date.now() + 3_600_000);
    expect((await transitionNightJournalEdition("e1", "schedule", { publishAt: at })).success).toBe(true);
    expect(db.night_journal_editions[0]).toMatchObject({ status: "SCHEDULED", publish_at: at });
    expect((await transitionNightJournalEdition("e1", "unschedule")).success).toBe(true);
    expect(db.night_journal_editions[0].status).toBe("DRAFT");
    await transitionNightJournalEdition("e1", "publish");
    expect((await transitionNightJournalEdition("e1", "unpublish")).success).toBe(true);
    expect(db.night_journal_editions[0].status).toBe("DRAFT");
    expect((await transitionNightJournalEdition("e1", "archive")).success).toBe(true);
    expect(db.night_journal_editions[0].status).toBe("ARCHIVED");
  });

  it("refuse une programmation sans date, une date passée ou illisible", async () => {
    expect((await transitionNightJournalEdition("e1", "schedule")).success).toBe(false);
    expect((await transitionNightJournalEdition("e1", "schedule", { publishAt: iso(Date.now() - 1000) })).success).toBe(false);
    expect((await transitionNightJournalEdition("e1", "schedule", { publishAt: "demain" })).success).toBe(false);
    expect(db.night_journal_editions[0].status).toBe("DRAFT");
  });

  it("refuse une action inconnue", async () => {
    expect((await transitionNightJournalEdition("e1", "delete" as never)).success).toBe(false);
  });
});

describe("regenerateNightJournal", () => {
  it("exige la confirmation", async () => {
    expect((await regenerateNightJournal("e1", false)).success).toBe(false);
    expect(generate).not.toHaveBeenCalled();
  });

  it("est refusée si l'édition est publiée ou programmée", async () => {
    db = seed("PUBLISHED");
    expect(await regenerateNightJournal("e1", true)).toMatchObject({ success: false, error: expect.stringContaining("dépublie") });
    db = seed("SCHEDULED");
    expect(await regenerateNightJournal("e1", true)).toMatchObject({ success: false });
    expect(generate).not.toHaveBeenCalled();
  });

  it("appelle la génération en mode régénération pour la date de l'édition", async () => {
    generate.mockResolvedValue({ action: "generated", editionId: "e2", version: 2, status: "DRAFT", recapDate: "2026-12-18", fallbacks: 1, costUsd: 0.012 });
    const r = await regenerateNightJournal("e1", true);
    expect(r).toMatchObject({ success: true, editionId: "e2" });
    expect(generate).toHaveBeenCalledWith("2026-12-18", expect.any(Number), { regenerate: true });
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "NIGHT_JOURNAL_REGENERATE", targetId: "e2" }));
  });

  it("rend l'échec ou le refus de la génération", async () => {
    generate.mockResolvedValue({ action: "failed", recapDate: "2026-12-18", reason: "panne" });
    expect(await regenerateNightJournal("e1", true)).toMatchObject({ success: false, error: expect.stringContaining("panne") });
    generate.mockResolvedValue({ action: "skipped", recapDate: "2026-12-18", reason: "génération en cours" });
    expect(await regenerateNightJournal("e1", true)).toMatchObject({ success: false });
    expect(audit).not.toHaveBeenCalled();
  });

  it("refuse une édition d'une autre compétition", async () => {
    db.competitions[0].id = "c2";
    expect((await regenerateNightJournal("e1", true)).success).toBe(false);
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("saveNightJournalSettings", () => {
  it("allume, change le thème et fusionne le jsonb sans perdre les autres clés", async () => {
    const r = await saveNightJournalSettings({ enabled: true, themeKey: "christmas", autoPublish: true });
    expect(r.success).toBe(true);
    expect(db.competitions[0]).toMatchObject({ night_journal: true, theme_key: "christmas", night_journal_settings: { autoPublish: true, alertMail: true } });
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "NIGHT_JOURNAL_SETTINGS" }));
  });

  it("n'écrit rien quand rien ne change, refuse un thème inconnu", async () => {
    expect(await saveNightJournalSettings({ enabled: false, autoPublish: false })).toEqual({ success: true, message: "Aucun changement." });
    expect(audit).not.toHaveBeenCalled();
    expect((await saveNightJournalSettings({ themeKey: "noel" })).success).toBe(false);
    expect(db.competitions[0].theme_key).toBe("default");
  });
});
