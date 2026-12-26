import { describe, expect, it, vi } from "vitest";
import { buildNightJournalFacts } from "../index";
import { sampleInput } from "../sampleView";
import { templateLeagueArticle, templatePersonalEditorial } from "../compose";
import type { LeagueArticle } from "../content";
import type { NightJournalFacts } from "../types";
import { buildCodeBook } from "./anonymize";
import { createNightJournalWriter, splitBatches } from "./index";
import { createAnthropicProvider, type AnthropicCreateFn, type JournalLlmProvider, type LlmRequest, type LlmResponse } from "./provider";

// Aucun appel réseau : le fournisseur est simulé.

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Faits d'une nuit réelle anonymisée, pseudos distincts des codes (pour tester les fuites). */
function makeFacts(nightId = "christmas-2026-12-18", optOutId?: string): NightJournalFacts {
  const input = sampleInput(nightId);
  if (optOutId) input.players = input.players.map((p) => (p.id === optOutId ? { ...p, popupMentionsOptOut: true } : p));
  input.players = input.players.map((p) => ({ ...p, label: `Zorglub${p.id.slice(-2)}` }));
  return buildNightJournalFacts(input);
}

function fakeProvider(handler: (req: LlmRequest, n: number) => LlmResponse | Promise<LlmResponse>) {
  const calls: LlmRequest[] = [];
  const provider: JournalLlmProvider = {
    name: "fake",
    model: "claude-haiku-5-5",
    async complete(req) {
      calls.push(req);
      return handler(req, calls.length);
    },
  };
  return { provider, calls };
}

const okRes = (obj: unknown): LlmResponse => ({
  ok: true,
  text: JSON.stringify(obj),
  usage: { input: 5000, output: 1500, cacheRead: 0, cacheWrite: 0 },
  model: "claude-haiku-5-5",
  stopReason: "end_turn",
  requestId: "req_1",
});

function deps(overrides: { spend?: () => Promise<number>; record?: (...a: never[]) => Promise<boolean> } = {}) {
  const record = vi.fn(async () => true);
  return { record, deps: { spend: overrides.spend ?? (async () => 0), record: (overrides.record as never) ?? record, sleep: async () => {} } };
}

/** Sortie de ligue valide : aucun chiffre, uniquement des codes de joueurs du paquet. */
function leagueOutput(facts: NightJournalFacts, patch: (o: ReturnType<typeof baseLeague>) => void = () => {}) {
  const book = buildCodeBook(facts);
  const o = baseLeague(facts, book);
  patch(o);
  return o;
}
function baseLeague(facts: NightJournalFacts, book = buildCodeBook(facts)) {
  return {
    titre: "Une nuit qui a fait parler",
    chapeau: "La ligue a pronostiqué, le parquet a tranché.",
    intro: "Un pari risqué, des pronos en pagaille, et une nuit à retenir.",
    rubriques: facts.rubriques.map((r) => ({
      categorie: r.categorie,
      surtitre: "peu importe",
      titre: r.joueurs.length ? `${book.codeOf.get(r.joueurs[0])} sort du lot` : "Le troupeau avance",
      texte: r.joueurs.length ? `${book.codeOf.get(r.joueurs[0])} avait vu juste, les faits le disent.` : "La ligue a suivi le mouvement.",
      chute: "Chapeau bas, ou presque.",
    })),
    bilan: "Rendez-vous demain pour la suite.",
  };
}

function personalOutput(facts: NightJournalFacts, ids: string[]) {
  const book = buildCodeBook(facts);
  return {
    editions: ids.map((id, i) => ({
      joueur: book.codeOf.get(id)!,
      titre: `Ta nuit, version ${["calme", "folle", "mitigée", "pleine", "brève", "tendue", "douce", "rude"][i % 8]}`,
      chapeau: "Une nuit à raconter.",
      intro: `Tu as joué, le classement a bougé, et ${book.codeOf.get(id)} garde le sourire.`,
      chute: "À demain.",
    })),
  };
}

describe("createNightJournalWriter : La nuit de la ligue", () => {
  it("sortie valide : jetons remis, anonymisation, journal de dépense", async () => {
    const facts = makeFacts();
    const { provider, calls } = fakeProvider(() => okRes(leagueOutput(facts)));
    const { record, deps: d } = deps();
    const { article, log } = await createNightJournalWriter({ provider, deps: d }).writeLeague(facts, []);

    expect(article.source).toBe("ai");
    expect(log.fallbacks).toBe(0);
    expect(log.calls).toBe(1);
    expect(log.provider).toBe("fake");
    expect(log.costUsd).toBeGreaterThan(0);
    expect(article.sections.length).toBe(facts.rubriques.length);
    const section = article.sections.find((s) => s.featuredUserIds.length)!;
    expect(section.source).toBe("ai");
    expect(section.titre).toMatch(/\{\{u:[0-9a-f-]{36}\}\}/);
    // Le surtitre vient du contrat, pas du modèle.
    expect(section.surtitre).not.toBe("peu importe");
    // Le modèle n'a vu ni uuid ni pseudo.
    const sent = calls[0].system + calls[0].user;
    expect(sent).not.toMatch(UUID_RE);
    expect(sent).not.toContain("Zorglub");
    expect(sent).toContain("Joueur 0");
    expect(record).toHaveBeenCalledWith("journalLigue", "claude-haiku-5-5", expect.objectContaining({ input_tokens: 5000 }), expect.objectContaining({ status: "ok", attempt: 1 }));
  });

  it("la mémoire éditoriale est injectée et ses jetons deviennent des codes", async () => {
    const facts = makeFacts();
    const someId = Object.keys(facts.joueurs)[0];
    const { provider, calls } = fakeProvider(() => okRes(leagueOutput(facts)));
    await createNightJournalWriter({ provider, deps: deps().deps }).writeLeague(facts, [
      { recapDate: "2026-12-17", titre: `Le récit de {{u:${someId}}} (Mardi gras)`, chutes: ["Chute d'hier"], categories: ["mvp_de_la_nuit"], featuredUserIds: [someId], titresPerso: ["Titre perso d'hier"] },
    ]);
    expect(calls[0].user).toContain("Mardi gras");
    expect(calls[0].user).toContain("Chute d'hier");
    expect(calls[0].user).not.toMatch(UUID_RE);
    expect(calls[0].user).not.toContain("{{u:");
  });

  it("JSON invalide : relance une fois puis gabarit complet, sans lever", async () => {
    const facts = makeFacts();
    const { provider, calls } = fakeProvider(() => ({ ...okRes({}), text: "pas du json" }) as LlmResponse);
    const { article, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writeLeague(facts, []);
    expect(calls.length).toBe(2);
    expect(article).toEqual(templateLeagueArticle(facts));
    expect(log.fallbacks).toBe(4 + facts.rubriques.length);
    expect(log.warnings.some((w) => w.code === "journal_ia_erreur")).toBe(true);
  });

  it("schéma Zod invalide : gabarit", async () => {
    const facts = makeFacts();
    const { provider } = fakeProvider(() => okRes({ titre: "seul" }));
    const { article, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writeLeague(facts, []);
    expect(article.source).toBe("template");
    expect(log.fallbacks).toBeGreaterThan(0);
  });

  it("chiffre inventé : seule la rubrique fautive retombe sur son gabarit", async () => {
    const facts = makeFacts();
    const { provider } = fakeProvider(() => okRes(leagueOutput(facts, (o) => { o.rubriques[0].texte += " Il a marqué 987 points."; })));
    const { article, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writeLeague(facts, []);
    const tpl = templateLeagueArticle(facts);
    const bad = article.sections.find((s) => s.categorie === facts.rubriques[0].categorie)!;
    expect(bad.source).toBe("template");
    expect(bad.texte).toBe(tpl.sections.find((s) => s.categorie === bad.categorie)!.texte);
    expect(article.sections.filter((s) => s.source === "ai").length).toBe(facts.rubriques.length - 1);
    expect(article.source).toBe("ai");
    expect(log.fallbacks).toBe(1);
    expect(log.warnings.find((w) => w.code === "journal_texte_refuse")!.detail).toContain("987");
  });

  it("nombre en lettres inventé, argent réel et « Christmas Day » le 18/12 : refusés ; « pari » accepté", async () => {
    const facts = makeFacts();
    const { provider } = fakeProvider(() =>
      okRes(leagueOutput(facts, (o) => {
        o.titre = "Un pari gagnant"; // permis
        o.chapeau = "Trente-sept euros dans la cagnotte."; // argent réel
        o.intro = "Une vraie nuit de Christmas Day."; // 18/12
        o.bilan = "Ils ont gagné quarante-sept places."; // nombre inventé
      })),
    );
    const { article, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writeLeague(facts, []);
    const tpl = templateLeagueArticle(facts);
    expect(article.titre).toBe("Un pari gagnant");
    expect(article.chapeau).toBe(tpl.chapeau);
    expect(article.intro).toBe(tpl.intro);
    expect(article.bilan.texte).toBe(tpl.bilan.texte);
    expect(log.fallbacks).toBe(3);
  });

  it("code de joueur étranger à la rubrique : refusé", async () => {
    const facts = makeFacts();
    const book = buildCodeBook(facts);
    const outsider = [...book.codeOf.entries()].find(([id]) => !facts.rubriques.some((r) => r.joueurs.includes(id)))![1];
    const { provider } = fakeProvider(() => okRes(leagueOutput(facts, (o) => { o.rubriques[0].chute = `${outsider} n'y est pour rien.`; })));
    const { article, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writeLeague(facts, []);
    expect(article.sections[0].source === "template" || article.sections.some((s) => s.source === "template")).toBe(true);
    expect(log.warnings.some((w) => w.detail.includes("code non autorisé"))).toBe(true);
    expect(log.fallbacks).toBe(1);
  });

  it("plafond atteint : aucun appel, gabarits, avertissement", async () => {
    const facts = makeFacts();
    const { provider, calls } = fakeProvider(() => okRes(leagueOutput(facts)));
    const { article, log } = await createNightJournalWriter({ provider, deps: deps({ spend: async () => 0.499 }).deps }).writeLeague(facts, []);
    expect(calls.length).toBe(0);
    expect(article).toEqual(templateLeagueArticle(facts));
    expect(log.calls).toBe(0);
    expect(log.warnings.some((w) => w.code === "journal_plafond")).toBe(true);
  });

  it("lecture du plafond en erreur : échoue fermé", async () => {
    const facts = makeFacts();
    const { provider, calls } = fakeProvider(() => okRes(leagueOutput(facts)));
    const { log } = await createNightJournalWriter({ provider, deps: deps({ spend: async () => { throw new Error("db"); } }).deps }).writeLeague(facts, []);
    expect(calls.length).toBe(0);
    expect(log.warnings.some((w) => w.code === "journal_plafond")).toBe(true);
  });

  it("journal de dépense illisible : les appels suivants sont refusés", async () => {
    const facts = makeFacts();
    const ids = Object.keys(facts.joueurs).slice(0, 12);
    const { provider, calls } = fakeProvider((req) => (req.system.includes("Ma nuit") ? okRes(personalOutput(facts, ids.slice(0, 6))) : okRes({})));
    const { deps: d } = deps({ record: async () => false });
    const writer = createNightJournalWriter({ provider, deps: d });
    await writer.writePersonal(facts, ids, []);
    // Premier lot passé, l'écriture a échoué : le second lot n'appelle pas le modèle.
    expect(calls.length).toBe(1);
  });

  it("le fournisseur qui lève ne fait jamais lever le rédacteur", async () => {
    const facts = makeFacts();
    const provider: JournalLlmProvider = { name: "boom", model: "claude-haiku-5-5", complete: async () => { throw new Error("réseau"); } };
    const writer = createNightJournalWriter({ provider, deps: deps().deps });
    const league = await writer.writeLeague(facts, []);
    expect(league.article.source).toBe("template");
    const id = Object.keys(facts.joueurs)[0];
    const perso = await writer.writePersonal(facts, [id], []);
    expect(perso.editions[id]).toEqual(templatePersonalEditorial(facts, id));
  });

  it("verrous : section et champs verrouillés conservés tels quels, rubrique verrouillée non demandée", async () => {
    const facts = makeFacts();
    const tpl = templateLeagueArticle(facts);
    const lockedCat = facts.rubriques[0].categorie;
    const existing: LeagueArticle = {
      ...tpl,
      titre: "TITRE DE L'ADMIN",
      motDeMathieu: "Un mot de Mathieu",
      lockedFields: ["titre"],
      sections: tpl.sections.map((s) => (s.categorie === lockedCat ? { ...s, texte: "Texte retouché à la main", locked: true, source: "manual" as const } : s)),
    };
    const { provider, calls } = fakeProvider(() => okRes(leagueOutput(facts)));
    const { article } = await createNightJournalWriter({ provider, existingLeague: existing, deps: deps().deps }).writeLeague(facts, []);

    expect(article.titre).toBe("TITRE DE L'ADMIN");
    expect(article.lockedFields).toEqual(["titre"]);
    expect(article.motDeMathieu).toBe("Un mot de Mathieu");
    const locked = article.sections.find((s) => s.categorie === lockedCat)!;
    expect(locked.texte).toBe("Texte retouché à la main");
    expect(locked.locked).toBe(true);
    expect(locked.source).toBe("manual");
    // Une seule section par catégorie, les autres réécrites.
    expect(article.sections.length).toBe(facts.rubriques.length);
    expect(article.sections.filter((s) => s.source === "ai").length).toBe(facts.rubriques.length - 1);
    // Le modèle sait que la catégorie est déjà écrite et ne reçoit pas ses faits.
    const packet = JSON.parse(calls[0].user.replace("PAQUET DE FAITS\n", ""));
    expect(packet.rubriques_deja_ecrites).toEqual([lockedCat]);
    expect(packet.rubriques.map((r: { categorie: string }) => r.categorie)).not.toContain(lockedCat);
    // Même si le modèle en écrit une quand même, elle est ignorée.
    expect(article.sections.find((s) => s.categorie === lockedCat)!.texte).toBe("Texte retouché à la main");
  });
});

describe("createNightJournalWriter : Ma nuit", () => {
  it("lot de 8 joueurs : un appel, un texte validé par joueur, codes → jetons", async () => {
    const facts = makeFacts();
    const ids = Object.keys(facts.joueurs).slice(0, 8);
    const { provider, calls } = fakeProvider(() => okRes(personalOutput(facts, ids)));
    const { record, deps: d } = deps();
    const { editions, log } = await createNightJournalWriter({ provider, deps: d }).writePersonal(facts, ids, []);

    expect(calls.length).toBe(1);
    expect(Object.keys(editions).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      expect(editions[id].source).toBe("ai");
      expect(editions[id].intro).toContain(`{{u:${id}}}`);
    }
    expect(log.fallbacks).toBe(0);
    expect(record).toHaveBeenCalledWith("journalPerso", "claude-haiku-5-5", expect.anything(), expect.anything());
    expect(calls[0].user).not.toMatch(UUID_RE);
    expect(calls[0].user).not.toContain("Zorglub");
    // L'évolution de rang est fournie, jamais à calculer.
    expect(calls[0].user).toContain('"evolution"');
  });

  it("12 joueurs : deux lots équilibrés de 6", async () => {
    const facts = makeFacts();
    const ids = Object.keys(facts.joueurs).slice(0, 12);
    let n = 0;
    const { provider, calls } = fakeProvider(() => okRes(personalOutput(facts, ids.slice(n * 6, ++n * 6))));
    const { editions } = await createNightJournalWriter({ provider, deps: deps().deps }).writePersonal(facts, ids, []);
    expect(calls.length).toBe(2);
    expect(Object.keys(editions).length).toBe(12);
    expect(Object.values(editions).every((e) => e.source === "ai")).toBe(true);
  });

  it("joueur manquant ou texte refusé : gabarit pour lui seul", async () => {
    const facts = makeFacts();
    const ids = Object.keys(facts.joueurs).slice(0, 6);
    const out = personalOutput(facts, ids);
    out.editions[1].intro = "Tu as marqué 4242 points."; // chiffre inventé
    const missing = out.editions.pop()!; // le dernier n'est pas rendu
    expect(missing).toBeTruthy();
    const { provider } = fakeProvider(() => okRes(out));
    const { editions, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writePersonal(facts, ids, []);
    expect(editions[ids[1]]).toEqual(templatePersonalEditorial(facts, ids[1]));
    expect(editions[ids[5]]).toEqual(templatePersonalEditorial(facts, ids[5]));
    expect(editions[ids[0]].source).toBe("ai");
    expect(log.fallbacks).toBe(2);
  });

  it("code d'un autre joueur dans un texte perso : refusé", async () => {
    const facts = makeFacts();
    const ids = Object.keys(facts.joueurs).slice(0, 5);
    const book = buildCodeBook(facts);
    const out = personalOutput(facts, ids);
    out.editions[0].chute = `Contrairement à ${book.codeOf.get(ids[1])}, tu t'en sors.`;
    const { provider } = fakeProvider(() => okRes(out));
    const { editions, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writePersonal(facts, ids, []);
    expect(editions[ids[0]].source).toBe("template");
    expect(log.fallbacks).toBe(1);
  });

  it("joueur opt-out : jamais nommé dans la ligue, pseudo en clair refusé", async () => {
    const optOutId = makeFacts().rubriques.flatMap((r) => r.joueurs)[0];
    const facts = makeFacts("christmas-2026-12-18", optOutId);
    const optOut = facts.joueurs[optOutId];
    expect(optOut.mentionnable).toBe(false);
    const { provider, calls } = fakeProvider(() => okRes(leagueOutput(facts, (o) => { o.intro = `${optOut!.label} a tout cassé.`; })));
    const { article, log } = await createNightJournalWriter({ provider, deps: deps().deps }).writeLeague(facts, []);
    const book = buildCodeBook(facts);
    expect(calls[0].user).not.toContain(book.codeOf.get(optOut!.id)!);
    expect(article.intro).toBe(templateLeagueArticle(facts).intro);
    expect(log.warnings.some((w) => w.detail.includes("pseudo"))).toBe(true);
    // Aucun jeton de l'opt-out dans l'article.
    expect(JSON.stringify(article.sections.map((s) => s.featuredUserIds))).not.toContain(optOut!.id);
  });

  it("splitBatches : jamais de lot isolé quand on peut équilibrer", () => {
    expect(splitBatches([1, 2, 3, 4, 5, 6, 7, 8, 9], 8).map((b) => b.length)).toEqual([5, 4]);
    expect(splitBatches(Array.from({ length: 17 }, (_, i) => i), 8).map((b) => b.length)).toEqual([6, 6, 5]);
    expect(splitBatches([1, 2, 3], 8).map((b) => b.length)).toEqual([3]);
    expect(splitBatches([], 8)).toEqual([]);
  });
});

describe("fournisseur Anthropic", () => {
  const response = { content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } };
  const req: LlmRequest = { system: "s", user: "u", maxTokens: 100, jsonSchema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] }, timeoutMs: 1000 };

  it("modèle par défaut Haiku 5.5, surchargeable par JOURNAL_LLM_MODEL, sortie structurée stricte", async () => {
    const create = vi.fn<AnthropicCreateFn>(async () => response);
    const p = createAnthropicProvider({ create });
    expect(p.model).toBe("claude-haiku-5-5");
    const res = await p.complete(req);
    expect(res.ok).toBe(true);
    const params = create.mock.calls[0][0] as { model: string; output_config: { format: { type: string; schema: { additionalProperties: boolean } } }; temperature?: unknown; thinking?: unknown };
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.output_config.format.type).toBe("json_schema");
    expect(params.output_config.format.schema.additionalProperties).toBe(false);
    expect(params.temperature).toBeUndefined();
    expect(params.thinking).toBeUndefined();

    vi.stubEnv("JOURNAL_LLM_MODEL", "claude-sonnet-5-5");
    expect(createAnthropicProvider({ create }).model).toBe("claude-sonnet-5-5");
    vi.unstubAllEnvs();
  });

  it("erreurs HTTP : résultat, jamais une exception", async () => {
    const err = Object.assign(new Error("surcharge"), { status: 529 });
    const p = createAnthropicProvider({ create: async () => { throw err; } });
    const res = await p.complete(req);
    expect(res).toMatchObject({ ok: false, kind: "api_error", retriable: true, httpStatus: 529 });
    const refused = await createAnthropicProvider({ create: async () => ({ ...response, stop_reason: "refusal" }) }).complete(req);
    expect(refused).toMatchObject({ ok: false, kind: "refusal", retriable: false });
  });

  it("clé absente : résultat « no_key »", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const res = await createAnthropicProvider().complete(req);
    expect(res).toMatchObject({ ok: false, kind: "no_key" });
    vi.unstubAllEnvs();
  });
});

describe("paquet « Ma nuit » : rang", () => {
  it("nomme le total de points sans ambiguïté (pas de « sur N »)", async () => {
    const { buildPersonalPacket } = await import("./anonymize");
    const facts = makeFacts();
    const id = Object.keys(facts.joueurs).find((k) => facts.joueurs[k].rang)!;
    const { packet } = buildPersonalPacket(facts, [id], [], buildCodeBook(facts));
    const r = facts.joueurs[id].rang!;
    expect((packet as { joueurs: { rang: unknown }[] }).joueurs[0].rang).toEqual({ position: r.rang, ex_aequo: r.exAequo, total_points_competition: r.total });
  });
});

describe("paquet : clés des prono bonus", () => {
  it("le modèle voit pari_du_joueur / resultat_nba, pas enonce / preuve ; version journal-v5", async () => {
    const { buildPersonalPacket, buildLeaguePacket } = await import("./anonymize");
    const { PROMPT_VERSION, SYSTEM_LIGUE, SYSTEM_PERSO } = await import("./prompts");
    expect(PROMPT_VERSION).toBe("journal-v5");
    expect(SYSTEM_LIGUE).toContain("PRONO BONUS");
    expect(SYSTEM_PERSO).toContain("nomme le joueur NBA");
    const facts = makeFacts();
    const book = buildCodeBook(facts);
    const id = Object.keys(facts.joueurs).find((k) => facts.joueurs[k].bonus.length)!;
    const b = facts.joueurs[id].bonus[0];
    const perso = JSON.stringify(buildPersonalPacket(facts, [id], [], book).packet);
    expect(perso).toContain("pari_du_joueur");
    expect(perso).toContain("resultat_nba");
    expect(perso).not.toMatch(/"enonce"|"preuve"/);
    expect(perso).toContain(b.enonce);
    const ligue = JSON.stringify(buildLeaguePacket(facts, [], book, []).packet);
    expect(ligue).not.toMatch(/"enonce"|"preuve"/);
    // Les faits stockés gardent leurs clés.
    expect(b).toHaveProperty("enonce");
  });
});
