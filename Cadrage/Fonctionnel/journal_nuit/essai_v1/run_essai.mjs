// Banc d'essai du Journal de la nuit (18/12/2026) : 4 modèles, mêmes faits,
// mêmes consignes. Script jetable, hors application : n'écrit ni en base ni
// dans ai_usage_logs. Données anonymisées (fixtures.json).
//
//   node --env-file=<.env.local> run_essai.mjs --dry
//   node --env-file=<.env.local> run_essai.mjs --probe            1 appel minuscule par fournisseur
//   node --env-file=<.env.local> run_essai.mjs --go --confirm 24 [--models A,B]
//
// Clés lues : ANTHROPIC_API_KEY, API_Google (ou GEMINI_API_KEY), API_Mistral
// (ou MISTRAL_API_KEY). Jamais affichées.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFacts, pickPersonalBatch } from "./facts.mjs";
import { PROMPT_VERSION, SCHEMA_LIGUE, SCHEMA_PERSO, SYSTEM_LIGUE, SYSTEM_PERSO, strict } from "./prompts.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);

// Libellés aveugles : la correspondance n'est écrite que dans results/cle.json.
const MODELS = {
  A: { provider: "mistral", model: "mistral-small-latest", price: [0.15, 0.6], tier: "gratuit (Experiment)" },
  B: { provider: "anthropic", model: "claude-sonnet-5-5", price: [2, 10], tier: "payant" },
  // gemini-3.8-flash et gemini-flash-latest : aucune réponse en 40 s au sondage du 18/12 (gratuit).
  // Prix payants des deux modèles retenus non relevés : coût marqué 0, à vérifier.
  C: { provider: "google", model: "gemini-3.5-flash", price: [0, 0], tier: "gratuit" },
  D: { provider: "anthropic", model: "claude-haiku-5-5", price: [0.1, 0.5], tier: "payant" },
  E: { provider: "google", model: "gemini-3.1-flash-lite", price: [0, 0], tier: "gratuit" },
};

const KEYS = {
  anthropic: process.env.ANTHROPIC_API_KEY,
  google: process.env.GEMINI_API_KEY || process.env.API_Google,
  mistral: process.env.MISTRAL_API_KEY || process.env.API_Mistral,
};

// ── Appels ───────────────────────────────────────────────────────────────────
function stripFences(text) {
  return text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
}

async function callModel(label, system, user, schema, maxTokens = 8000) {
  const m = MODELS[label];
  const t0 = Date.now();
  let res, body, text, usage;
  const signal = AbortSignal.timeout(150_000);
  if (m.provider === "anthropic") {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal,
      headers: { "x-api-key": KEYS.anthropic, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: m.model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { format: { type: "json_schema", schema: strict(schema) } },
      }),
    });
    body = await res.json();
    text = (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("");
    usage = { input: body.usage?.input_tokens ?? 0, output: body.usage?.output_tokens ?? 0 };
  } else if (m.provider === "google") {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m.model}:generateContent`, {
      method: "POST",
      signal,
      headers: { "x-goog-api-key": KEYS.google, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, maxOutputTokens: maxTokens },
      }),
    });
    body = await res.json();
    text = (body.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
    const u = body.usageMetadata ?? {};
    usage = { input: u.promptTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
  } else {
    res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      signal,
      headers: { Authorization: `Bearer ${KEYS.mistral}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: m.model,
        max_tokens: maxTokens,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name: "journal", schema: strict(schema), strict: true } },
      }),
    });
    body = await res.json();
    text = body.choices?.[0]?.message?.content ?? "";
    usage = { input: body.usage?.prompt_tokens ?? 0, output: body.usage?.completion_tokens ?? 0 };
  }
  const latencyMs = Date.now() - t0;
  const costUsd = (usage.input * m.price[0] + usage.output * m.price[1]) / 1e6;
  if (!res.ok) return { ok: false, http: res.status, error: JSON.stringify(body).slice(0, 400), latencyMs, usage, costUsd };
  try {
    return { ok: true, data: JSON.parse(stripFences(text)), latencyMs, usage, costUsd };
  } catch {
    return { ok: false, http: res.status, error: "JSON invalide", raw: text.slice(0, 2000), latencyMs, usage, costUsd };
  }
}

async function callWithRetry(label, system, user, schema, check) {
  const attempts = [];
  for (let i = 0; i < 2; i++) {
    let r;
    try {
      r = await callModel(label, system, user, schema);
    } catch (e) {
      r = { ok: false, error: e.name === "TimeoutError" ? "délai dépassé (150 s)" : String(e), latencyMs: 150_000, usage: { input: 0, output: 0 }, costUsd: 0 };
    }
    attempts.push({ ok: r.ok, http: r.http, error: r.error, latencyMs: r.latencyMs, usage: r.usage, costUsd: r.costUsd });
    if (r.ok) {
      const shape = check(r.data);
      if (!shape) return { ...r, attempts };
      attempts.at(-1).error = `forme : ${shape}`;
    }
    if (r.http === 429) await new Promise((ok) => setTimeout(ok, 30_000));
    else await new Promise((ok) => setTimeout(ok, 3_000));
  }
  return { ok: false, attempts };
}

// ── Contrôles ────────────────────────────────────────────────────────────────
const MOTS_NOMBRES = { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, "dix-sept": 17, "dix-huit": 18, "dix-neuf": 19, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100 };
const INTERDITS = /(?<![\p{L}])(pari|paris(?! ?\()|parier|parie|parié|miser|misé|mise|mises|argent|euros?|cotes?|jour de noël)(?![\p{L}])/giu;

function numbersIn(obj) {
  return new Set((JSON.stringify(obj).match(/\d+/g) ?? []).map(Number));
}

function audit(texts, allowedNumbers, allowedCodes) {
  const all = texts.join("\n");
  const unknownNumbers = [...new Set((all.match(/\d+/g) ?? []).map(Number))].filter((n) => !allowedNumbers.has(n));
  const words = all.toLowerCase().match(/[\p{L}-]+/gu) ?? [];
  const unknownWordNumbers = [...new Set(words.filter((w) => MOTS_NOMBRES[w] && !allowedNumbers.has(MOTS_NOMBRES[w])))];
  const codes = [...new Set(all.match(/Joueur \d{2}/g) ?? [])];
  const foreignCodes = codes.filter((c) => !allowedCodes.has(c));
  const forbidden = [...new Set((all.match(INTERDITS) ?? []).map((w) => w.toLowerCase()))];
  return { mots: words.length, chiffres_inconnus: unknownNumbers, nombres_en_lettres_inconnus: unknownWordNumbers, codes_etrangers: foreignCodes, vocabulaire_interdit: forbidden };
}

const ngrams = (text, n = 4) => {
  const w = text.toLowerCase().replace(/joueur \d{2}/g, "joueur").match(/[\p{L}']+/gu) ?? [];
  return new Set(w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(" ")));
};

// ── Paquets ──────────────────────────────────────────────────────────────────
const clean = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === "code" || k === "proba" ? undefined : x)));

function leaguePacket(facts, memory) {
  return {
    competition: facts.competition,
    theme: facts.theme,
    date_parution: facts.date_parution,
    collectif: facts.collectif,
    rubriques: clean(facts.rubriques),
    bilan: facts.bilan,
    deja_publie: memory,
  };
}

function personalPacket(facts, players, featured, memory) {
  return {
    competition: facts.competition,
    theme: facts.theme,
    resultats: facts.collectif.matchs.map((m) => m.score),
    prochain_match: facts.collectif.prochain_match,
    deja_publie: memory,
    joueurs: players.map((p) => ({
      code: p.code,
      scenario: p.scenario,
      points_nuit: p.points,
      bons_vainqueurs: p.bons_vainqueurs,
      pronos: p.pronos,
      bonus: p.bonus,
      rang: p.rang,
      rang_avant: p.rang_avant,
      premier_classement: p.premier_classement,
      retard_sur_devant: p.retard_sur_devant,
      retard_sur_leader: p.retard_sur_leader,
      cite_dans_la_ligue: featured.has(p.code),
    })),
  };
}

// ── Plan ─────────────────────────────────────────────────────────────────────
const fixtures = JSON.parse(fs.readFileSync(path.join(here, "fixtures.json"), "utf8")).sort((a, b) => a.recap_date.localeCompare(b.recap_date));
const labels = (opt("--models") ?? "A,B,C,D,E").split(",");
const nights = fixtures.map((n) => ({ night: n, facts: buildFacts(n) }));
const plannedCalls = labels.length * nights.length * 2;

if (flag("--dry")) {
  for (const { facts } of nights) {
    const sizeL = JSON.stringify(leaguePacket(facts, [])).length;
    const sizeP = JSON.stringify(personalPacket(facts, pickPersonalBatch(facts), new Set(), [])).length;
    console.log(`${facts.nuit} : ${facts.rubriques.length} rubriques, paquet ligue ${sizeL} car., lot perso ${sizeP} car., avertissements ${facts.avertissements.length}`);
  }
  console.log(`Appels prévus : ${plannedCalls} (${labels.join(", ")}).`);
  process.exit(0);
}

if (flag("--probe")) {
  for (const label of labels) {
    const r = await callModel(label, "Réponds en JSON.", 'Renvoie {"titre": "ok"} exactement.', { type: "object", properties: { titre: { type: "string" } }, required: ["titre"] }, 200);
    console.log(label, MODELS[label].model, r.ok ? `OK ${JSON.stringify(r.data)} ${r.latencyMs} ms` : `ÉCHEC ${r.http} ${r.error}`);
  }
  process.exit(0);
}

if (!flag("--go") || Number(opt("--confirm")) !== plannedCalls) {
  console.error(`Refus : relancer avec --go --confirm ${plannedCalls}.`);
  process.exit(2);
}

// ── Exécution ────────────────────────────────────────────────────────────────
const outDir = path.join(here, "results");
fs.mkdirSync(outDir, { recursive: true });
const results = {};
const checkLigue = (d) => (Array.isArray(d?.rubriques) && d.titre ? null : "titre ou rubriques manquants");

for (const label of labels) {
  results[label] = [];
  const memory = []; // mémoire éditoriale propre au modèle (anti-répétition)
  for (const { facts } of nights) {
    const lp = leaguePacket(facts, memory.slice(-7));
    const league = await callWithRetry(label, SYSTEM_LIGUE, `PAQUET DE FAITS\n${JSON.stringify(lp)}`, SCHEMA_LIGUE, checkLigue);
    const featured = new Set(facts.rubriques.flatMap((r) => r.joueurs));
    const batch = pickPersonalBatch(facts);
    const pp = personalPacket(facts, batch, featured, memory.slice(-7));
    const checkPerso = (d) => (Array.isArray(d?.editions) && d.editions.length === batch.length ? null : `editions : ${d?.editions?.length ?? 0} sur ${batch.length}`);
    if (MODELS[label].provider === "google") await new Promise((ok) => setTimeout(ok, 8_000));
    const perso = await callWithRetry(label, SYSTEM_PERSO, `PAQUET DE FAITS\n${JSON.stringify(pp)}`, SCHEMA_PERSO, checkPerso);

    const leagueAudit = league.ok
      ? audit([league.data.titre, league.data.chapeau, league.data.intro, ...league.data.rubriques.flatMap((r) => [r.titre, r.texte, r.chute]), league.data.bilan], numbersIn(lp), new Set([...featured, ...facts.bilan.podium.map((p) => p.joueur)]))
      : null;
    const persoAudits = perso.ok
      ? perso.data.editions.map((e) => {
          const p = pp.joueurs.find((j) => j.code === e.joueur);
          return { joueur: e.joueur, ...audit([e.titre, e.chapeau, e.intro, e.chute], numbersIn({ ...pp, joueurs: p ? [p] : [] }), new Set([e.joueur])) };
        })
      : null;
    // Similarité intra-lot : part des 4-grammes partagés entre intros du même lot
    let intraLot = null;
    if (perso.ok) {
      const grams = perso.data.editions.map((e) => ngrams(`${e.titre} ${e.chapeau} ${e.intro}`));
      let shared = 0, total = 0;
      grams.forEach((g, i) => g.forEach((x) => { total++; if (grams.some((h, j) => j !== i && h.has(x))) shared++; }));
      intraLot = total ? Math.round((shared / total) * 100) : 0;
    }
    if (league.ok) {
      memory.push({ titre: league.data.titre, chutes: league.data.rubriques.map((r) => r.chute) });
      if (perso.ok) memory.at(-1).titres_perso = perso.data.editions.map((e) => e.titre);
    }
    results[label].push({ nuit: facts.nuit, league, perso, leagueAudit, persoAudits, intraLot, batch: batch.map((b) => `${b.code} (${b.scenario})`) });
    console.log(`${label} ${facts.nuit} : ligue ${league.ok ? "ok" : "ÉCHEC"}, perso ${perso.ok ? "ok" : "ÉCHEC"}`);
  }
}

fs.writeFileSync(path.join(outDir, "resultats.json"), JSON.stringify({ prompt_version: PROMPT_VERSION, results }, null, 2));
fs.writeFileSync(path.join(outDir, "cle.json"), JSON.stringify(Object.fromEntries(labels.map((l) => [l, MODELS[l]])), null, 2));
console.log("Écrit : results/resultats.json et results/cle.json (ne pas ouvrir la clé avant de noter).");
