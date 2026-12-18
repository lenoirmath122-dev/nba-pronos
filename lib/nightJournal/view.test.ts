import { describe, expect, it } from "vitest";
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
