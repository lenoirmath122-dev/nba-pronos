import "server-only";
import { z } from "zod";
import { JOURNAL_DAILY_COST_CAP_USD, estimateCostUsd, estimateWorstCaseCostUsd, getTodaySpendUsd, recordAnthropicUsage, type AnthropicUsage, type UsageMeta } from "@/lib/ai/usageTracking";
import { withRetries } from "@/lib/ai/retry";
import { templateLeagueArticle, templatePersonalEditorial, tokenizeLabels } from "../compose";
import {
  type EditorialMemory,
  type LeagueArticle,
  type LeagueHeadField,
  type LeagueSection,
  type NightJournalWriter,
  type PersonalEditorial,
  type WriterLog,
} from "../content";
import type { NightJournalFacts, NightWarning } from "../types";
import { buildCodeBook, buildLeaguePacket, buildPersonalPacket, decodeCodes, leagueVisible, numbersOf, type CodeBook } from "./anonymize";
import { MATCH_SMALL_NUMBERS, checkText, type CheckContext } from "./checks";
import {
  LEAGUE_JSON_SCHEMA,
  PERSONAL_JSON_SCHEMA,
  PROMPT_VERSION,
  SYSTEM_LIGUE,
  SYSTEM_LIGUE_GRANDE_NUIT,
  SYSTEM_PERSO,
  leagueOutputSchema,
  personalOutputSchema,
} from "./prompts";
import { createAnthropicProvider, type JournalLlmProvider } from "./provider";

export { DEFAULT_JOURNAL_MODEL, createAnthropicProvider, journalModelFromEnv } from "./provider";
export type { JournalLlmProvider } from "./provider";
export { PROMPT_VERSION } from "./prompts";

// Journal de la nuit, Lot 1b : le rédacteur IA (interface NightJournalWriter du
// contrat content.ts). Il ne lève JAMAIS : sortie refusée, plafond atteint ou
// panne → gabarit de repli, compté dans `log.fallbacks` avec un avertissement.

export type LlmCallSite = "journalLigue" | "journalPerso";
type RecordFn = (callSite: string, model: string, usage: AnthropicUsage, meta?: UsageMeta) => Promise<boolean>;

export type WriterOptions = {
  provider?: JournalLlmProvider;
  /** Surcharge le modèle du fournisseur par défaut (sinon JOURNAL_LLM_MODEL, sinon Haiku 5.5). */
  model?: string;
  /** Article déjà en base : les sections `locked` et les champs de `lockedFields` sont conservés tels quels. */
  existingLeague?: LeagueArticle | null;
  dailyCapUsd?: number;
  /** Joueurs par appel « Ma nuit » (5 à 10 ; défaut 8). */
  batchSize?: number;
  timeoutMs?: number;
  deps?: {
    spend?: () => Promise<number>;
    record?: RecordFn;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  };
};

// 4000 tronquait l'article de la ligue (5 rubriques) au premier essai réel du 18/12/2026.
const LEAGUE_MAX_TOKENS = 10_000;
// Grande nuit (un récit par match + 7 rubriques) : article deux à trois fois plus long.
const LEAGUE_BIG_MAX_TOKENS = 20_000;
const LEAGUE_BIG_TIMEOUT_MS = 75_000; // 2 essais + les perso tiennent dans maxDuration (300 s)
// 6000 tronquait des lots de 7 joueurs (≈ 700 jetons par joueur) au même essai.
const PERSO_MAX_TOKENS = 12_000;
const RUN_DEADLINE_MS = 150_000;
const MAX_BATCH = 10;
const MIN_BATCH = 5;
const HEAD_FIELDS: LeagueHeadField[] = ["titre", "chapeau", "intro", "bilan"];

type CallOutcome<T> = { data: T | null; reason: string | null };

/** Répartit n joueurs en lots égaux de `size` au plus (jamais un lot isolé de 1 à 4 s'il y a de quoi équilibrer). */
export function splitBatches<T>(items: T[], size: number): T[][] {
  if (!items.length) return [];
  const max = Math.min(MAX_BATCH, Math.max(MIN_BATCH, Math.floor(size)));
  const count = Math.ceil(items.length / max);
  const per = Math.ceil(items.length / count);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += per) out.push(items.slice(i, i + per));
  return out;
}

export function createNightJournalWriter(options: WriterOptions = {}): NightJournalWriter {
  const provider = options.provider ?? createAnthropicProvider({ model: options.model });
  const cap = options.dailyCapUsd ?? JOURNAL_DAILY_COST_CAP_USD;
  const now = options.deps?.now ?? Date.now;
  const spend = options.deps?.spend ?? (() => getTodaySpendUsd("journal"));
  const record: RecordFn = options.deps?.record ?? recordAnthropicUsage;
  const timeoutMs = options.timeoutMs ?? 60_000;
  // Cumul du run (le journal peut échouer : on ne s'y fie pas seul) et fermeture si l'écriture échoue.
  const run = { spentUsd: 0, journalFailed: false };

  function newLog(): WriterLog & { _t0: number } {
    return {
      provider: provider.name,
      model: provider.model,
      promptVersion: PROMPT_VERSION,
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      fallbacks: 0,
      warnings: [],
      _t0: now(),
    };
  }
  const finish = (log: WriterLog & { _t0: number }): WriterLog => {
    const { _t0, ...rest } = log;
    return { ...rest, latencyMs: Math.max(0, now() - _t0) };
  };
  const warn = (log: WriterLog, code: string, detail: string) => log.warnings.push({ code, bloquant: false, detail } satisfies NightWarning);

  /** Un appel au modèle (relances comprises) : plafond vérifié avant chaque tentative, jamais de levée. */
  async function callJson<T>(
    log: WriterLog,
    site: LlmCallSite,
    system: string,
    user: string,
    maxTokens: number,
    jsonSchema: Record<string, unknown>,
    schema: z.ZodType<T>,
    callTimeoutMs: number = timeoutMs,
  ): Promise<CallOutcome<T>> {
    const worst = estimateWorstCaseCostUsd(provider.model, system.length + user.length, maxTokens);
    try {
      const outcome = await withRetries<{ data: T | null; reason: string | null; retriable: boolean; retryAfterMs?: number }>(
        async (attempt) => {
          if (run.journalFailed) return { data: null, reason: "plafond : journal de dépense illisible", retriable: false };
          let today: number;
          try {
            today = await spend();
          } catch {
            today = Number.POSITIVE_INFINITY;
          }
          const known = Math.max(today, run.spentUsd);
          if (!Number.isFinite(known) || known + worst > cap) {
            return { data: null, reason: `plafond quotidien atteint (${cap} $)`, retriable: false };
          }
          const t0 = now();
          const res = await provider.complete({ system, user, maxTokens, jsonSchema, timeoutMs: callTimeoutMs });
          const latency = Math.max(0, now() - t0);
          log.calls += 1;

          const usage = res.usage;
          const timedOut = !res.ok && res.kind === "timeout";
          let costUsd = 0;
          let billed: AnthropicUsage = { input_tokens: 0, output_tokens: 0 };
          if (usage) {
            billed = { input_tokens: usage.input, output_tokens: usage.output, cache_read_input_tokens: usage.cacheRead, cache_creation_input_tokens: usage.cacheWrite };
            costUsd = estimateCostUsd(provider.model, billed);
            log.inputTokens += usage.input;
            log.outputTokens += usage.output;
          } else if (timedOut) {
            costUsd = worst; // une requête abandonnée peut être facturée
          }
          log.costUsd += costUsd;
          run.spentUsd += costUsd;

          // Texte → JSON → Zod.
          let data: T | null = null;
          let reason: string | null = null;
          let status: string;
          if (!res.ok) {
            status = res.kind;
            reason = `${res.kind} : ${res.message}`;
          } else {
            const parsed = parseJson(res.text);
            const zod = parsed.ok ? schema.safeParse(parsed.value) : null;
            if (parsed.ok && zod?.success) {
              data = zod.data;
              status = "ok";
            } else {
              status = "invalid_output";
              reason = parsed.ok ? `schéma : ${zod && !zod.success ? zod.error.issues.map((i) => `${i.path.join(".") || "(racine)"} ${i.message}`).slice(0, 3).join("; ") : ""}` : `JSON invalide : ${parsed.error}`;
            }
          }
          // Une ligne de journal par tentative ayant atteint l'API.
          let written = false;
          try {
            written = await record(site, provider.model, billed, {
              status,
              stopReason: res.ok ? res.stopReason : null,
              requestId: res.ok ? res.requestId : (res.requestId ?? null),
              latencyMs: latency,
              attempt,
              estimatedCostUsd: costUsd,
            });
          } catch {
            written = false;
          }
          if (!written) run.journalFailed = true;
          const retriable = data === null && (res.ok ? true : res.retriable);
          return { data, reason, retriable, retryAfterMs: res.ok ? undefined : res.retryAfterMs };
        },
        {
          maxAttempts: 2,
          deadlineMs: now() + RUN_DEADLINE_MS,
          backoffMs: [2000],
          now,
          sleep: options.deps?.sleep,
        },
      );
      const last = outcome.result;
      if (!last) return { data: null, reason: "délai de génération épuisé" };
      return { data: last.data, reason: last.data ? null : (last.reason ?? "échec") };
    } catch (err) {
      return { data: null, reason: `erreur inattendue : ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  function fallbackWarning(log: WriterLog, reason: string) {
    const code = /plafond/.test(reason) ? "journal_plafond" : "journal_ia_erreur";
    warn(log, code, reason);
  }

  // ── La nuit de la ligue ────────────────────────────────────────────────────
  async function writeLeague(facts: NightJournalFacts, memory: EditorialMemory) {
    const log = newLog();
    let fallback: LeagueArticle | null = null;
    try {
      fallback = templateLeagueArticle(facts);
      const existing = options.existingLeague ?? null;
      const lockedSections = existing?.sections.filter((s) => s.locked) ?? [];
      const lockedHead = new Set(existing?.lockedFields ?? []);
      const book = buildCodeBook(facts);
      const { packet, allowedCodes } = buildLeaguePacket(facts, memory, book, lockedSections.map((s) => s.id));
      const packetNoMemory = { ...packet, deja_publie: [] };
      const allowedNumbers = numbersOf(packetNoMemory);
      const visible = leagueVisible(facts);
      const forbiddenLabels = Object.values(facts.joueurs).filter((p) => !visible.has(p.id)).map((p) => p.label);

      const sections = fallback.sections;
      const big = facts.rubriques.some((r) => r.categorie === "le_match");
      // Récit d'un match : seuls les chiffres de CE match sont permis (pas ceux du match d'à côté).
      const numbersById = new Map(
        facts.rubriques
          .filter((r) => r.categorie === "le_match")
          .map((r) => [r.id!, new Set([...numbersOf(r.faits), ...MATCH_SMALL_NUMBERS, facts.collectif.matchs.length])] as const),
      );
      const call = await callJson(log, "journalLigue", big ? SYSTEM_LIGUE_GRANDE_NUIT : SYSTEM_LIGUE, `PAQUET DE FAITS\n${JSON.stringify(packet)}`, big ? LEAGUE_BIG_MAX_TOKENS : LEAGUE_MAX_TOKENS, LEAGUE_JSON_SCHEMA as unknown as Record<string, unknown>, leagueOutputSchema, big ? Math.max(timeoutMs, LEAGUE_BIG_TIMEOUT_MS) : timeoutMs);

      const ctxFor = (codes: ReadonlySet<string>, numbers: ReadonlySet<number>): CheckContext => ({ allowedNumbers: numbers, allowedCodes: codes, forbiddenLabels, dateParution: facts.dateParution });
      const ok = (text: string, field: Parameters<typeof checkText>[1], codes: ReadonlySet<string>, what: string, numbers: ReadonlySet<number> = allowedNumbers) => {
        const issues = checkText(text, field, ctxFor(codes, numbers));
        if (issues.length) {
          log.fallbacks += 1;
          warn(log, "journal_texte_refuse", `${what} : ${issues.join(" ; ")}`);
          return false;
        }
        return true;
      };
      const tk = (text: string) => decodeCodes(text.trim(), book);

      const article: LeagueArticle = { ...fallback, sections: [] };
      let aiUnits = 0;
      const head = (f: "titre" | "chapeau" | "intro") => {
        const value = call.data?.[f];
        if (value !== undefined && ok(value, f, allowedCodes, f)) {
          article[f] = tk(value);
          aiUnits += 1;
        }
      };
      if (call.data) {
        head("titre");
        head("chapeau");
        head("intro");
        if (ok(call.data.bilan, "bilan", allowedCodes, "bilan")) {
          article.bilan = { ...fallback.bilan, texte: tk(call.data.bilan) };
          aiUnits += 1;
        }
      } else {
        log.fallbacks += 4;
        fallbackWarning(log, call.reason ?? "échec");
      }

      // Sections : l'ordre du modèle, repli par rubrique, verrouillées conservées.
      const bySection = new Map(sections.map((s) => [s.id, s] as const));
      const used = new Set<string>();
      const generated: LeagueSection[] = [];
      for (const r of call.data?.rubriques ?? []) {
        const base = bySection.get(r.categorie);
        if (!base || used.has(r.categorie) || lockedSections.some((l) => l.id === base.id)) {
          warn(log, "journal_rubrique_ignoree", `rubrique « ${r.categorie} » inconnue, doublon ou verrouillée`);
          continue;
        }
        used.add(r.categorie);
        const codes = new Set(base.featuredUserIds.filter((id) => visible.has(id)).map((id) => book.codeOf.get(id)!));
        const numbers = numbersById.get(base.id) ?? allowedNumbers;
        const good = ok(r.titre, "titre", codes, `rubrique ${r.categorie}/titre`, numbers) && ok(r.texte, "texte", codes, `rubrique ${r.categorie}/texte`, numbers) && ok(r.chute, "chute", codes, `rubrique ${r.categorie}/chute`, numbers);
        if (good) {
          aiUnits += 1;
          generated.push({ ...base, titre: tk(r.titre), texte: tk(r.texte), chute: tk(r.chute), source: "ai" });
        } else generated.push(base);
      }
      for (const base of sections) {
        if (used.has(base.id) || lockedSections.some((l) => l.id === base.id)) continue;
        generated.push(base);
        if (call.data) {
          log.fallbacks += 1;
          warn(log, "journal_texte_refuse", `rubrique ${base.id} absente de la sortie`);
        } else log.fallbacks += 1;
      }
      // Le combo d'abord, les rubriques dans l'ordre du modèle, les matchs à la fin dans l'ordre chronologique.
      const rank = (s: LeagueSection) => (s.categorie === "le_combo" ? -1 : s.categorie === "le_match" ? 1 + sections.findIndex((x) => x.id === s.id) : 0);
      const merged = [...generated].sort((a, b) => rank(a) - rank(b));
      // Sections verrouillées : textes repris tels quels, à leur ancienne place (combo et matchs gardent
      // la leur) ; le tableau du combo est un calcul, il est rafraîchi.
      for (const l of lockedSections) {
        const at = Math.min(existing!.sections.indexOf(l), merged.length);
        const combo = bySection.get(l.id)?.combo;
        merged.splice(at, 0, combo ? { ...l, combo } : l);
      }
      article.sections = merged.sort((a, b) => rank(a) - rank(b));

      // Champs d'en-tête verrouillés + mot de Mathieu : conservés tels quels.
      if (existing) {
        article.motDeMathieu = existing.motDeMathieu;
        article.lockedFields = [...lockedHead];
        for (const f of HEAD_FIELDS) {
          if (!lockedHead.has(f)) continue;
          if (f === "bilan") article.bilan = { ...article.bilan, texte: existing.bilan.texte };
          else article[f] = existing[f];
        }
      }
      article.source = aiUnits > 0 ? "ai" : "template";
      return { article, log: finish(log) };
    } catch (err) {
      log.fallbacks += 1;
      warn(log, "journal_ia_erreur", `erreur inattendue : ${err instanceof Error ? err.message : String(err)}`);
      return { article: fallback ?? safeTemplateLeague(facts), log: finish(log) };
    }
  }

  // ── Ma nuit ────────────────────────────────────────────────────────────────
  async function writePersonal(facts: NightJournalFacts, userIds: string[], memory: EditorialMemory) {
    const log = newLog();
    const editions: Record<string, PersonalEditorial> = {};
    const known = userIds.filter((id) => facts.joueurs[id]);
    try {
      for (const id of userIds) if (!facts.joueurs[id]) warn(log, "journal_joueur_inconnu", `joueur absent des faits : ${id}`);
      const book: CodeBook = buildCodeBook(facts);
      for (const batch of splitBatches(known, options.batchSize ?? 8)) {
        await writeBatch(facts, batch, memory, book, log, editions);
      }
    } catch (err) {
      warn(log, "journal_ia_erreur", `erreur inattendue : ${err instanceof Error ? err.message : String(err)}`);
    }
    // Quoi qu'il arrive : un texte par joueur demandé et connu.
    for (const id of known) {
      if (!editions[id]) {
        editions[id] = safeTemplatePersonal(facts, id);
        log.fallbacks += 1;
      }
    }
    return { editions, log: finish(log) };
  }

  async function writeBatch(
    facts: NightJournalFacts,
    batch: string[],
    memory: EditorialMemory,
    book: CodeBook,
    log: WriterLog,
    editions: Record<string, PersonalEditorial>,
  ) {
    const { packet, numbersByCode, commonNumbers } = buildPersonalPacket(facts, batch, memory, book);
    const call = await callJson(log, "journalPerso", SYSTEM_PERSO, `PAQUET DE FAITS\n${JSON.stringify(packet)}`, PERSO_MAX_TOKENS, PERSONAL_JSON_SCHEMA as unknown as Record<string, unknown>, personalOutputSchema);
    if (!call.data) {
      fallbackWarning(log, call.reason ?? "échec");
      return; // les gabarits sont posés en fin de writePersonal
    }
    const inBatch = new Map(batch.map((id) => [book.codeOf.get(id)!, id] as const));
    for (const e of call.data.editions) {
      const id = inBatch.get(e.joueur.trim());
      if (!id || editions[id]) {
        warn(log, "journal_edition_ignoree", `édition pour « ${e.joueur} » inconnue ou en double`);
        continue;
      }
      const code = book.codeOf.get(id)!;
      const own = numbersByCode.get(code) ?? new Set<number>();
      const ctx: CheckContext = {
        allowedNumbers: new Set([...own, ...commonNumbers]),
        allowedCodes: new Set([code]),
        // Les autres joueurs ne doivent jamais apparaître en clair.
        forbiddenLabels: Object.values(facts.joueurs).filter((p) => p.id !== id).map((p) => p.label),
        dateParution: facts.dateParution,
      };
      const issues = [
        ...checkText(e.titre, "titre", ctx),
        ...checkText(e.chapeau, "chapeau", ctx),
        ...checkText(e.intro, "intro", ctx),
        ...checkText(e.chute, "chute", ctx),
      ];
      if (issues.length) {
        warn(log, "journal_texte_refuse", `édition ${code} : ${[...new Set(issues)].join(" ; ")}`);
        continue; // gabarit posé et compté en fin de writePersonal
      }
      const t = (s: string) => decodeCodes(s.trim(), book);
      editions[id] = { titre: t(e.titre), chapeau: t(e.chapeau), intro: t(e.intro), chute: t(e.chute), source: "ai" };
    }
  }

  return { writeLeague, writePersonal };
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = text.trim();
  const fenced = /^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?\s*```$/.exec(trimmed);
  try {
    return { ok: true, value: JSON.parse(fenced ? fenced[1].trim() : trimmed) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// Gabarits « à toute épreuve » : ils ne devraient jamais lever, mais le contrat l'exige.
function safeTemplateLeague(facts: NightJournalFacts): LeagueArticle {
  return templateLeagueArticle(facts);
}
function safeTemplatePersonal(facts: NightJournalFacts, id: string): PersonalEditorial {
  try {
    return templatePersonalEditorial(facts, id);
  } catch {
    return { titre: tokenizeLabels("Ta nuit", facts), chapeau: "", intro: "", chute: "", source: "template" };
  }
}
