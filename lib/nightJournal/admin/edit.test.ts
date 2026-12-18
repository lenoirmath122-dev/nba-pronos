import { describe, expect, it } from "vitest";
import { applyContentEdit, editorFields } from "./edit";
import { testContent, U1, U2 } from "./testContent";

const users = new Map([
  [U1, { pseudo: "Maxime", popupMentionsOptOut: false }],
  [U2, { pseudo: "Laurie", popupMentionsOptOut: true }],
]);
const closed = [
  { userId: U1, pseudo: "Maxime" },
  { userId: U2, pseudo: "Laurie" },
];

describe("editorFields", () => {
  it("montre les pseudos réels, même pour un joueur discret", () => {
    const f = editorFields(testContent(), new Map([...users].map(([k, v]) => [k, { ...v, popupMentionsOptOut: false }])));
    expect(f.titre).toBe("Nuit de gala pour @Maxime");
    expect(f.sections[1].texte).toBe("@Laurie a échoué de peu.");
  });
});

describe("applyContentEdit", () => {
  it("ne verrouille rien quand le texte est inchangé", () => {
    const c = testContent();
    const shown = editorFields(c, new Map([...users].map(([k, v]) => [k, { ...v, popupMentionsOptOut: false }])));
    const r = applyContentEdit(c, { titre: shown.titre, sections: [{ id: "mvp_de_la_nuit", texte: shown.sections[0].texte }] }, new Map([...users].map(([k, v]) => [k, { ...v, popupMentionsOptOut: false }])), closed);
    expect(r).toMatchObject({ ok: true, changed: [] });
  });

  it("retouche le titre : retokenise les pseudos, verrouille le champ, source manuelle", () => {
    const r = applyContentEdit(testContent(), { titre: "Grande nuit pour @Maxime" }, users, closed);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.content.league.titre).toBe(`Grande nuit pour {{u:${U1}}}`);
    expect(r.content.league.lockedFields).toEqual(["titre"]);
    expect(r.content.league.source).toBe("manual");
    expect(r.changed).toEqual(["titre"]);
  });

  it("retouche une rubrique : locked + manual, les autres intactes", () => {
    const r = applyContentEdit(testContent(), { sections: [{ id: "le_presque", texte: "@Laurie a presque gagné." }] }, users, closed);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [mvp, presque] = r.content.league.sections;
    expect(presque).toMatchObject({ locked: true, source: "manual", texte: `{{u:${U2}}} a presque gagné.` });
    expect(mvp).toMatchObject({ locked: false, source: "ai" });
  });

  it("retire un jeton collé à la main (injection)", () => {
    const r = applyContentEdit(testContent(), { chapeau: `Voici {{u:${U2}}} !` }, users, closed);
    expect(r.ok && r.content.league.chapeau).toBe("Voici  !");
  });

  it("masquer et réordonner ne verrouillent pas", () => {
    const r = applyContentEdit(testContent(), { sections: [{ id: "mvp_de_la_nuit", hidden: true }], order: ["le_presque", "mvp_de_la_nuit"] }, users, closed);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.content.league.sections.map((s) => s.id)).toEqual(["le_presque", "mvp_de_la_nuit"]);
    expect(r.content.league.sections[1]).toMatchObject({ hidden: true, locked: false, source: "ai" });
    expect(r.content.league.lockedFields).toEqual([]);
  });

  it("le mot de Mathieu s'écrit et s'efface sans verrou", () => {
    const a = applyContentEdit(testContent(), { motDeMathieu: "  Bravo à tous.  " }, users, closed);
    expect(a.ok && a.content.league.motDeMathieu).toBe("Bravo à tous.");
    if (!a.ok) return;
    const b = applyContentEdit(a.content, { motDeMathieu: "" }, users, closed);
    expect(b.ok && b.content.league.motDeMathieu).toBeNull();
  });

  it("refuse vide, trop long, rubrique ou ordre invalide", () => {
    expect(applyContentEdit(testContent(), { titre: "  " }, users, closed).ok).toBe(false);
    expect(applyContentEdit(testContent(), { chapeau: "x".repeat(401) }, users, closed).ok).toBe(false);
    expect(applyContentEdit(testContent(), { sections: [{ id: "nope", texte: "x" }] }, users, closed).ok).toBe(false);
    expect(applyContentEdit(testContent(), { order: ["le_presque"] }, users, closed).ok).toBe(false);
    expect(applyContentEdit(testContent(), { order: ["le_presque", "le_presque"] }, users, closed).ok).toBe(false);
  });

  it("ne modifie pas le contenu d'origine", () => {
    const c = testContent();
    applyContentEdit(c, { titre: "Autre" }, users, closed);
    expect(c).toEqual(testContent());
  });
});
