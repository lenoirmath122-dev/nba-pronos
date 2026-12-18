import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeSupabase } from "./fakeSupabase";
import { loadJournalNotice } from "./notice";
import { COMP, NOW_MS, RECAP_DATE, U1, U2, U3, nightDb } from "./testDb";

const client = (db: ReturnType<typeof nightDb>) => fakeSupabase(db) as unknown as SupabaseClient;
const edition = (over: Record<string, unknown> = {}) => ({
  id: "e1",
  competition_id: COMP,
  recap_date: RECAP_DATE,
  version: 1,
  status: "PUBLISHED",
  expires_at: null,
  content: { league: { titre: `Le duel de {{u:${U2}}} et {{u:${U3}}}` } },
  ...over,
});
const perso = (user: string, titre: string) => ({ edition_id: "e1", user_id: user, content: { editorial: { titre } } });

describe("loadJournalNotice : ce que le récap sait de l'édition du jour", () => {
  beforeEach(() => {
    process.env.NIGHT_JOURNAL_ENABLED = "1";
  });
  afterEach(() => {
    delete process.env.NIGHT_JOURNAL_ENABLED;
  });
  const load = (db: ReturnType<typeof nightDb>, ids = [U1, U2]) => loadJournalNotice(RECAP_DATE, NOW_MS, ids, { client: client(db) });

  it("éteint : variable d'environnement absente, ou compétition sans Journal", async () => {
    const db = nightDb();
    db.night_journal_editions = [edition()];
    delete process.env.NIGHT_JOURNAL_ENABLED;
    expect(await load(db)).toEqual({ kind: "off" });
    process.env.NIGHT_JOURNAL_ENABLED = "1";
    expect(await load(nightDb({ nightJournal: false }))).toEqual({ kind: "off" });
  });

  it("aucune édition ou génération en cours : pending (elle peut encore arriver)", async () => {
    const db = nightDb();
    expect(await load(db)).toEqual({ kind: "pending" });
    db.night_journal_editions = [edition({ status: "GENERATING", content: null })];
    expect(await load(db)).toEqual({ kind: "pending" });
  });

  it("brouillon, bloquée, programmée, expirée : none, le récap reste inchangé", async () => {
    for (const status of ["DRAFT", "BLOCKED", "SCHEDULED"]) {
      const db = nightDb();
      db.night_journal_editions = [edition({ status })];
      expect(await load(db)).toEqual({ kind: "none", status });
    }
    const db = nightDb();
    db.night_journal_editions = [edition({ expires_at: new Date(NOW_MS - 1000).toISOString() })];
    expect(await load(db)).toMatchObject({ kind: "none" });
  });

  it("publiée : titre perso du joueur sinon titre de la ligue, jetons résolus, aucune édition périmée prise", async () => {
    const db = nightDb();
    db.night_journal_editions = [edition(), edition({ id: "old", version: 0, status: "SUPERSEDED" })];
    db.night_journal_user_editions = [perso(U1, "Ta nuit en or")];
    const notice = await load(db);
    expect(notice.kind).toBe("ready");
    if (notice.kind !== "ready") return;
    expect(notice.editionId).toBe("e1");
    expect(notice.headlineFor(U1)).toBe("Ta nuit en or");
    // U3 a refusé d'être cité : « un joueur discret » ; U2 est nommé.
    expect(notice.headlineFor(U2)).toBe("Le duel de Bastien et un joueur discret");
    expect(notice.headlineFor("inconnu")).toBe("Le duel de Bastien et un joueur discret");
  });

  it("une lecture en échec ne lève pas et laisse le récap inchangé", async () => {
    const broken = { from: () => { throw new Error("boum"); } } as unknown as SupabaseClient;
    expect(await loadJournalNotice(RECAP_DATE, NOW_MS, [U1], { client: broken })).toEqual({ kind: "off" });
  });
});
