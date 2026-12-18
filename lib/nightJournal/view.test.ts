import { describe, expect, it } from "vitest";
import { currentRpc } from "./fakeSupabase";
import { COMP, NOW_MS, RECAP_DATE, U1, nightDb } from "./testDb";
import { toNightJournalPayload, type CurrentNightJournalRaw } from "./view";
import { templateEdition } from "./compose";
import { sampleInput, SAMPLE_NIGHTS } from "./sampleView";

const night = SAMPLE_NIGHTS[0];
function raw(over: Partial<CurrentNightJournalRaw> = {}): { raw: CurrentNightJournalRaw; ids: string[] } {
  const input = sampleInput(night);
  const { content, personals } = templateEdition(input, "comp");
  const ids = input.players.map((p) => p.id);
  const names = Object.fromEntries(input.players.map((p) => [p.id, p.label]));
  return { ids, raw: { editionId: "e1", version: 2, publishedAt: "2026-12-18T10:00:00.000Z", autoShow: true, content, me: personals[0], names, discreet: [], ...over } };
}

describe("toNightJournalPayload (réponse de la RPC → popup)", () => {
  it("résout les jetons en pseudos et rend la table des noms", () => {
    const { raw: r } = raw();
    expect(JSON.stringify(r.content)).toContain("{{u:");
    const out = toNightJournalPayload(r);
    expect(JSON.stringify(out.view)).not.toContain("{{u:");
    expect(out.view).toMatchObject({ editionId: "e1", version: 2, autoShow: true });
    expect(out.view.me?.userId).toBe(r.me!.userId);
    expect(out.names).toEqual(r.names);
  });

  it("un refus d'être cité devient « un joueur discret », un compte supprimé « un ancien joueur »", () => {
    const { raw: base, ids } = raw();
    const text = (id: string) => `{{u:${id}}}`;
    const withTokens = { ...base, content: { ...base.content, league: { ...base.content.league, intro: `${text(ids[0])}, ${text(ids[1])} et ${text(ids[2])}` } } };
    const discreetId = ids[1];
    const goneId = ids[2];
    const names = Object.fromEntries(Object.entries(base.names).filter(([id]) => id !== discreetId && id !== goneId));
    const out = toNightJournalPayload({ ...withTokens, names, discreet: [discreetId] });
    expect(out.view.content.league.intro).toBe(`@${base.names[ids[0]]}, un joueur discret et un ancien joueur`);
    // Aucun pseudo d'un refus d'être cité ou d'un compte supprimé n'est envoyé.
    expect(Object.keys(out.names)).not.toContain(discreetId);
    expect(JSON.stringify(out)).not.toContain(base.names[discreetId]);
    expect(JSON.stringify(out)).not.toContain(base.names[goneId]);
  });

  it("sans édition perso : me reste null", () => {
    expect(toNightJournalPayload(raw({ me: null }).raw).view.me).toBeNull();
  });
});

describe("current_night_journal (réplique de la sélection, après revue)", () => {
  const mk = (night_journal: boolean) => {
    const db = nightDb({ nightJournal: night_journal });
    db.night_journal_editions = [{ id: "e1", competition_id: COMP, recap_date: RECAP_DATE, version: 1, status: "PUBLISHED", published_at: new Date(NOW_MS - 3_600_000).toISOString(), expires_at: null, content: { league: {} } }, { id: "e2", competition_id: COMP, recap_date: "2026-12-19", version: 1, status: "DRAFT", content: { league: {} } }];
    return db;
  };
  it("sert l'édition publiée quand l'interrupteur night_journal est actif", () => {
    const out = currentRpc(mk(true), U1, NOW_MS)() as { editionId: string; autoShow: boolean };
    expect(out.editionId).toBe("e1");
    expect(out.autoShow).toBe(true);
  });
  it("ne sert plus rien dès que l'interrupteur est coupé, même pour une édition déjà publiée", () => {
    expect(currentRpc(mk(false), U1, NOW_MS)()).toBeNull();
  });
  it("refuse un brouillon demandé par identifiant, et un visiteur anonyme", () => {
    expect(currentRpc(mk(true), U1, NOW_MS)({ p_edition: "e2" })).toBeNull();
    expect(currentRpc(mk(true), null, NOW_MS)()).toBeNull();
  });
});
