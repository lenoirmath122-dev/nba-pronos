// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SAMPLE_NIGHTS, sampleInput, sampleNightJournalView, sampleProfiles } from "@/lib/nightJournal/sampleView";
import type { NightJournalView, PersonalEdition } from "@/lib/nightJournal/content";
import type { PronoFact } from "@/lib/nightJournal/types";
import { NightJournalPopup } from "./NightJournalPopup";
import { splitMentions } from "./types";

afterEach(cleanup);

const NIGHT = SAMPLE_NIGHTS[0];
const names = (night: string) => Object.fromEntries(sampleInput(night).players.map((p) => [p.id, p.label]));

function viewFor(scenario?: string, night: string = NIGHT): NightJournalView {
  const profile = scenario ? sampleProfiles(night).find((p) => p.scenario === scenario) : sampleProfiles(night)[0];
  return sampleNightJournalView(night, profile?.userId ?? null);
}

function withMe(view: NightJournalView, patch: (me: PersonalEdition) => PersonalEdition): NightJournalView {
  const me = structuredClone(view.me!);
  delete me.detail.matchs; // rendu des éditions antérieures au 26/12/2026
  return { ...view, me: patch(me) };
}

function prono(i: number, ok: boolean): PronoFact {
  return {
    match: `AAA 100–9${i} BBB`,
    choix: "AAA",
    ecartPrevu: 5,
    ecartReel: 9 - i,
    bonVainqueur: ok,
    ecartExact: false,
    pointsVainqueur: ok ? 3 : 0,
    pointsEcart: 0,
    pointsTotal: ok ? 3 : 0,
    calcule: true,
  };
}

function open(view: NightJournalView, extra: Partial<React.ComponentProps<typeof NightJournalPopup>> = {}) {
  const onClose = vi.fn();
  render(<NightJournalPopup view={view} names={names(NIGHT)} onClose={onClose} {...extra} />);
  return { onClose };
}

describe("Journal de la nuit : structure", () => {
  it("est un dialogue annoncé, avec Ma nuit ouvert par défaut", () => {
    open(viewFor());
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Ma nuit" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "La nuit de la ligue" }).getAttribute("aria-selected")).toBe("false");
    expect(screen.getByRole("tabpanel")).toBeTruthy();
  });

  it("affiche la semaine figée dans l'édition, rien sinon", () => {
    const view = viewFor();
    open(view);
    expect(screen.queryByText("Semaine test")).toBeNull();
    cleanup();
    open({ ...view, content: { ...view.content, week: { name: "Semaine test", colors: ["#4F585E"] } } });
    expect(screen.getByText("Semaine test")).toBeTruthy();
  });

  it("navigue entre les onglets au clavier", () => {
    open(viewFor());
    const me = screen.getByRole("tab", { name: "Ma nuit" });
    fireEvent.keyDown(me, { key: "ArrowRight" });
    const league = screen.getByRole("tab", { name: "La nuit de la ligue" });
    expect(league.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(league);
    fireEvent.keyDown(league, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Ma nuit" }).getAttribute("aria-selected")).toBe("true");
  });

  it("se ferme avec Échap et le bouton, et rend le focus", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { onClose } = open(viewFor());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Fermer" })[0]);
    expect(onClose).toHaveBeenCalledTimes(2);
    cleanup();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("affiche l'action principale et un pied de page fixe", () => {
    open(viewFor());
    const link = screen.getByRole("link", { name: "Voir le classement" });
    expect(link.getAttribute("href")).toBe("/leaderboard");
    expect(screen.getByRole("button", { name: "Plus tard" })).toBeTruthy();
  });

  it("applique le thème de l'édition, et celui forcé par l'aperçu", () => {
    open(viewFor());
    expect(screen.getByRole("dialog").getAttribute("data-journal-theme")).toBe("christmas");
    cleanup();
    open(viewFor(), { themeOverride: "playoffs" });
    expect(screen.getByRole("dialog").getAttribute("data-journal-theme")).toBe("playoffs");
  });
});

describe("Ma nuit : cas de rendu", () => {
  it("aucun prono : pas de points ni de bons vainqueurs, pas de détail de pronos", () => {
    const view = withMe(viewFor(), (me) => ({
      ...me,
      scenario: "aucun_prono",
      chiffres: { ...me.chiffres, pointsNuit: 0, bonsVainqueurs: { bons: 0, total: 0 } },
      detail: { pronos: [], bonus: [], bonusCompetition: [] },
    }));
    open(view);
    expect(screen.queryByText("Points de la nuit")).toBeNull();
    expect(screen.queryByText(/Bons? vainqueurs?$/)).toBeNull();
    expect(screen.queryByText("Ton prono")).toBeNull();
    expect(screen.queryByText("Tes pronos")).toBeNull();
    expect(screen.getByText("Classement")).toBeTruthy();
  });

  it("bonus seul : les points viennent du pari, sans liste de pronos", () => {
    const view = withMe(viewFor(), (me) => ({
      ...me,
      scenario: "bonus_seul",
      chiffres: { ...me.chiffres, pointsNuit: 4, bonsVainqueurs: { bons: 0, total: 0 } },
      detail: { pronos: [], bonus: [{ enonce: "LeBron à 25 points", statut: "réussi", points: 4, preuve: "27 points" }], bonusCompetition: [] },
    }));
    open(view);
    expect(screen.getByText("+4")).toBeTruthy();
    expect(screen.getByText("Ton pari")).toBeTruthy();
    expect(screen.getByText("LeBron à 25 points")).toBeTruthy();
    expect(screen.queryByText("Tes pronos")).toBeNull();
  });

  it("ex aequo : le rang est suivi de la mention", () => {
    const view = withMe(viewFor(), (me) => ({ ...me, chiffres: { ...me.chiffres, rang: { rang: 3, exAequo: true, total: 12 }, evolution: 2, premierClassement: false } }));
    open(view);
    const band = within(screen.getByLabelText("Ta nuit en chiffres"));
    expect(band.getByText("3e")).toBeTruthy();
    expect(band.getByText(/ex aequo/)).toBeTruthy();
    expect(band.getByText(/\+2 places/)).toBeTruthy();
  });

  it("premier classement : pas d'évolution chiffrée", () => {
    const view = withMe(viewFor(), (me) => ({ ...me, chiffres: { ...me.chiffres, rang: { rang: 1, exAequo: false, total: 8 }, evolution: null, premierClassement: true } }));
    open(view);
    expect(screen.getByText("1er")).toBeTruthy();
    expect(screen.getByText("Premier classement")).toBeTruthy();
    expect(screen.queryByText(/places?$/)).toBeNull();
  });

  it("perte de places : signe moins typographique et texte (pas seulement une couleur)", () => {
    const view = withMe(viewFor(), (me) => ({ ...me, chiffres: { ...me.chiffres, rang: { rang: 5, exAequo: false, total: 9 }, evolution: -1, premierClassement: false } }));
    open(view);
    expect(screen.getByText(/−1 place$/)).toBeTruthy();
  });

  it("2 matchs : les deux pronos sont listés d'emblée", () => {
    const view = withMe(viewFor(), (me) => ({ ...me, detail: { ...me.detail, bonus: [], pronos: [prono(1, true), prono(2, false)] } }));
    open(view);
    expect(screen.getByText("Tes pronos")).toBeTruthy();
    expect(screen.getByText("AAA 100–91 BBB")).toBeTruthy();
    expect(screen.getByText("AAA 100–92 BBB")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Voir le détail/ })).toBeNull();
  });

  it("4 pronos ou plus : résumé, détail dépliable", () => {
    const view = withMe(viewFor(), (me) => ({ ...me, detail: { ...me.detail, bonus: [], pronos: [1, 2, 3, 4, 5].map((i) => prono(i, i % 2 === 1)) } }));
    open(view);
    expect(screen.getByText(/3 bons vainqueurs sur 5/)).toBeTruthy();
    const toggle = screen.getByRole("button", { name: "Voir le détail des 5 pronos" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const list = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(list.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(list.hidden).toBe(false);
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
  });

  it("résultats provisoires : la mention est affichée", () => {
    const base = viewFor();
    open({ ...base, content: { ...base.content, provisional: true } });
    expect(screen.getByRole("note").textContent).toMatch(/provisoires/);
  });

  it("pas de mention provisoire sur une édition définitive", () => {
    const base = viewFor();
    open({ ...base, content: { ...base.content, provisional: false } });
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("joueur cité : invitation vers La nuit de la ligue", () => {
    const view = withMe(viewFor(), (me) => ({ ...me, citeDansLaLigue: true }));
    open(view);
    fireEvent.click(screen.getByRole("button", { name: "Lis La nuit de la ligue" }));
    expect(screen.getByRole("tab", { name: "La nuit de la ligue" }).getAttribute("aria-selected")).toBe("true");
  });

  it("joueur non mentionné : pas d'invitation", () => {
    const view = withMe(viewFor(), (me) => ({ ...me, citeDansLaLigue: false }));
    open(view);
    expect(screen.queryByRole("button", { name: "Lis La nuit de la ligue" })).toBeNull();
  });

  it("sans édition personnelle : l'article de la ligue seul, sans onglets", () => {
    open(viewFor("introuvable"));
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("article", { name: "La nuit de la ligue" })).toBeTruthy();
  });
});

describe("Ma nuit, match par match", () => {
  it("liste chaque match, joué ou non, le combo et le total", () => {
    const view = withMe(viewFor(), (me) => ({
      ...me,
      chiffres: { ...me.chiffres, pointsNuit: 30 },
      detail: {
        pronos: [], bonus: [],
        bonusCompetition: [{ label: "Combo de Noël", points: 10, detail: { pointsDesPronos: 20, bonsVainqueurs: 4, multiplicateur: 1.5 } }],
        matchs: [
          { matchId: "m1", score: "AAA 100–91 BBB", points: 20, prono: prono(1, true), paris: [{ enonce: "LeBron à 25 points", statut: "réussi", points: 17, preuve: "27 points." }], resume: "x" },
          { matchId: "m2", score: "CCC 100–54 DDD", points: 0, prono: null, paris: [], resume: "Vainqueur : CCC, de 46 points." },
        ],
      },
    }));
    open(view);
    expect(screen.getByText("Ta nuit, match par match")).toBeTruthy();
    expect(screen.getByText("AAA 100–91 BBB")).toBeTruthy();
    expect(screen.getByText("pas de prono")).toBeTruthy();
    expect(screen.getByText("Vainqueur : CCC, de 46 points.")).toBeTruthy();
    expect(screen.getByText(/4 bons vainqueurs : 20 pts de pronos, x1,5/)).toBeTruthy();
    expect(screen.getByText("Total de ta nuit").parentElement!.textContent).toBe("Total de ta nuit+30");
  });
});

describe("pseudos mis en valeur", () => {
  it("seulement les mentions connues, la plus longue d'abord", () => {
    const n = { a: "So", b: "So Long", c: "Nico" };
    const hits = (t: string) => splitMentions(t, n).filter((p) => p.mention).map((p) => p.text);
    expect(hits("So, @So Long et @So. @Nicolas non, Nico non plus, @Nico oui")).toEqual(["@So Long", "@So", "@Nico"]);
    expect(splitMentions("a @So b", n).map((p) => p.text).join("")).toBe("a @So b");
  });
});

describe("La nuit de la ligue et liste complète", () => {
  it("combo détaillé, et récits de match après le podium", () => {
    const base = viewFor();
    const [first] = base.content.league.sections;
    const [id, pseudo] = Object.entries(names(NIGHT))[0];
    const sections = [
      { ...first, id: "match_1", categorie: "le_match" as const, surtitre: "SCORE DU MATCH", hidden: false },
      { ...first, id: "le_combo", categorie: "le_combo" as const, surtitre: "LE COMBO", hidden: false, combo: { regle: "La règle.", exemple: null, paliers: [{ bonsVainqueurs: 5, multiplicateur: 2, joueurs: 0 }], lignes: [{ userId: id, pointsDesPronos: 47, multiplicateur: 1.5, points: 24 }, { userId: null, pointsDesPronos: 32, multiplicateur: 1.25, points: 8 }] } },
    ];
    open({ ...base, content: { ...base.content, league: { ...base.content.league, sections } } });
    fireEvent.click(screen.getByRole("tab", { name: "La nuit de la ligue" }));
    const rows = within(screen.getByRole("list", { name: "Joueurs récompensés" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([`${pseudo}47 pts, x1,5+24`, "un joueur discret32 pts, x1,25+8"]);
    expect(screen.getByText("personne")).toBeTruthy();
    const podium = screen.getByText("Le podium de la nuit");
    expect(podium.compareDocumentPosition(screen.getByText("LE COMBO")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(podium.compareDocumentPosition(screen.getByText("SCORE DU MATCH")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("affiche signature, rubriques, podium et mot de Mathieu signé", () => {
    const base = viewFor();
    const view = { ...base, content: { ...base.content, league: { ...base.content.league, motDeMathieu: "Bravo à tous." } } };
    open(view);
    fireEvent.click(screen.getByRole("tab", { name: "La nuit de la ligue" }));
    expect(screen.getByText("Par la rédaction de Panier Ballon")).toBeTruthy();
    expect(screen.getByText("Le podium de la nuit")).toBeTruthy();
    expect(screen.getByText("Bravo à tous.")).toBeTruthy();
    expect(screen.getByText("Le mot de Mathieu")).toBeTruthy();
    for (const sec of view.content.league.sections.filter((x) => !x.hidden)) {
      expect(screen.getByText(sec.surtitre)).toBeTruthy();
    }
  });

  it("masque les rubriques cachées par l'admin", () => {
    const base = viewFor();
    const sections = base.content.league.sections.map((x, i) => (i === 0 ? { ...x, hidden: true, surtitre: "SURTITRE CACHÉ" } : x));
    open({ ...base, content: { ...base.content, league: { ...base.content.league, sections } } });
    fireEvent.click(screen.getByRole("tab", { name: "La nuit de la ligue" }));
    expect(screen.queryByText("SURTITRE CACHÉ")).toBeNull();
  });

  it("liste tous les pronos en plein écran avec filtres, Échap revient au Journal", () => {
    const { onClose } = open(viewFor());
    fireEvent.click(screen.getByRole("tab", { name: "La nuit de la ligue" }));
    fireEvent.click(screen.getByRole("button", { name: "Lire tous les pronos de la nuit" }));
    expect(screen.getByText("Tous les pronos de la nuit")).toBeTruthy();
    const all = screen.getAllByRole("listitem").length;
    fireEvent.click(screen.getByRole("button", { name: "Réussis" }));
    const ok = screen.queryAllByRole("listitem").length;
    fireEvent.click(screen.getByRole("button", { name: "Ratés" }));
    const ko = screen.queryAllByRole("listitem").length;
    expect(ok).toBeLessThan(all);
    expect(ko).toBeLessThan(all);
    fireEvent.click(screen.getByRole("button", { name: "Bonus" }));
    expect(screen.getByRole("button", { name: "Bonus" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: "La nuit de la ligue" })).toBeTruthy();
  });

  it("n'expose jamais un uuid : un joueur inconnu devient « un joueur discret »", () => {
    const base = viewFor();
    const view = { ...base, content: { ...base.content, league: { ...base.content.league, bilan: { ...base.content.league.bilan, podium: [{ userId: null, points: 7 }] } } } };
    render(<NightJournalPopup view={view} names={{}} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "La nuit de la ligue" }));
    expect(screen.getByText("un joueur discret")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});
