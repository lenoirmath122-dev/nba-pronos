import { makeToken } from "@/lib/weeklyPopup/tokens";
import type { EditorialMemory } from "../content";
import type { NightJournalFacts } from "../types";

// Anonymisation : le modèle ne voit que des codes (« Joueur 07 »), jamais un
// pseudo ni un uuid. Les codes sont attribués dans l'ordre des identifiants
// (stables pour une nuit donnée). Le rédacteur remet les jetons {{u:uuid}} en
// sortie (`decodeCodes`).

export const CODE_RE = /Joueur \d{2}/g;
const UUID_ANY_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TOKEN_ANY_RE = /\{\{u:([^}]*)\}\}/g;
/** Clés retirées du paquet : identifiants internes et probabilités (pas de pourcentage dans les textes). */
const DROPPED_KEYS = new Set(["id", "proba", "matchId"]);

export type CodeBook = {
  /** uuid → « Joueur NN », tous les joueurs de la nuit. */
  codeOf: Map<string, string>;
  /** « Joueur NN » → uuid. */
  idOf: Map<string, string>;
};

export function buildCodeBook(facts: NightJournalFacts): CodeBook {
  const ids = Object.keys(facts.joueurs).sort();
  const codeOf = new Map<string, string>();
  const idOf = new Map<string, string>();
  ids.forEach((id, i) => {
    const code = `Joueur ${String(i + 1).padStart(2, "0")}`;
    codeOf.set(id, code);
    idOf.set(code, id);
  });
  return { codeOf, idOf };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Rend un texte sans pseudo ni uuid : jetons et libellés remplacés par les codes visibles. */
export function scrubText(text: string, facts: NightJournalFacts, book: CodeBook, visible: ReadonlySet<string>): string {
  let out = text.replace(TOKEN_ANY_RE, (_m, id: string) => (visible.has(id) ? (book.codeOf.get(id) ?? "un joueur") : "un joueur"));
  out = out.replace(UUID_ANY_RE, (id) => (visible.has(id) ? (book.codeOf.get(id) ?? "un joueur") : "un joueur"));
  const players = Object.values(facts.joueurs)
    .filter((p) => p.label && p.label.length >= 3)
    .sort((a, b) => b.label.length - a.label.length);
  for (const p of players) {
    const replacement = visible.has(p.id) ? (book.codeOf.get(p.id) ?? "un joueur") : "un joueur discret";
    // Libellé = code : rien à faire (évite de remplacer « Joueur 03 » par un autre code).
    if (p.label === replacement) continue;
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(p.label)}(?![\\p{L}\\p{N}])`, "giu"), replacement);
  }
  return out;
}

/** Clés des prono bonus renommées pour le modèle (le contenu stocké garde `enonce`/`preuve`). */
const MODEL_KEY_RENAMES: Record<string, string> = { enonce: "pari_du_joueur", preuve: "resultat_nba" };

/** Copie profonde sans uuid ni pseudo : ids → codes, clés internes retirées. */
export function scrubValue(value: unknown, facts: NightJournalFacts, book: CodeBook, visible: ReadonlySet<string>): unknown {
  if (typeof value === "string") {
    if (book.codeOf.has(value)) return visible.has(value) ? book.codeOf.get(value) : "un joueur discret";
    return scrubText(value, facts, book, visible);
  }
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, facts, book, visible));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([k]) => !DROPPED_KEYS.has(k))
        .map(([k, v]) => [MODEL_KEY_RENAMES[k] ?? k, scrubValue(v, facts, book, visible)]),
    );
  }
  return value;
}

/** Mémoire éditoriale vue par le modèle : titres et chutes seulement, jetons → codes. */
export function memoryView(memory: EditorialMemory, facts: NightJournalFacts, book: CodeBook, visible: ReadonlySet<string>) {
  const s = (t: string) => scrubText(t, facts, book, visible);
  return memory.slice(-7).map((e) => ({
    titre: s(e.titre),
    chutes: e.chutes.map(s),
    categories: e.categories,
    titres_perso: e.titresPerso.map(s),
  }));
}

export type LeaguePacket = { packet: Record<string, unknown>; allowedCodes: Set<string> };

/** Joueurs que l'article collectif peut nommer : mentionnables seulement (opt-out exclus). */
export function leagueVisible(facts: NightJournalFacts): Set<string> {
  return new Set(facts.mentionnables.filter((id) => facts.joueurs[id]?.mentionnable));
}

export function buildLeaguePacket(
  facts: NightJournalFacts,
  memory: EditorialMemory,
  book: CodeBook,
  lockedIds: string[],
): LeaguePacket {
  const visible = leagueVisible(facts);
  const sc = (v: unknown) => scrubValue(v, facts, book, visible);
  const rubriques = facts.rubriques.filter((r) => !lockedIds.includes(r.id ?? r.categorie));
  const allowed = new Set<string>();
  for (const r of facts.rubriques) for (const id of r.joueurs) if (visible.has(id)) allowed.add(book.codeOf.get(id)!);
  for (const p of facts.bilan.podium) if (p.joueur && visible.has(p.joueur)) allowed.add(book.codeOf.get(p.joueur)!);
  const packet = {
    competition: facts.competition.label,
    theme: facts.competition.theme,
    date_parution: facts.dateParution,
    // La feuille de match n'est envoyée qu'une fois, dans la rubrique du match.
    collectif: sc({ ...facts.collectif, matchs: facts.collectif.matchs.map((m) => ({ ...m, stats: undefined })) }),
    rubriques: rubriques.map((r) => ({ categorie: r.id ?? r.categorie, joueurs: sc(r.joueurs), faits: sc(r.faits) })),
    rubriques_deja_ecrites: lockedIds,
    bilan: sc({ podium: facts.bilan.podium.map((p) => ({ joueur: p.joueur, points: p.points })), bonus: facts.bilan.bonus, prochain_match: facts.bilan.prochainMatch }),
    deja_publie: memoryView(memory, facts, book, visible),
  };
  return { packet, allowedCodes: allowed };
}

export type PersonalPacket = {
  packet: Record<string, unknown>;
  /** Par code de joueur : chiffres que son texte peut citer. */
  numbersByCode: Map<string, Set<number>>;
  /** Chiffres communs à tout le lot (scores, prochain match, date). */
  commonNumbers: Set<number>;
};

export function numbersOf(value: unknown): Set<number> {
  const text = JSON.stringify(value).replace(CODE_RE, " ");
  return new Set((text.match(/\d+/g) ?? []).map(Number));
}

export function buildPersonalPacket(
  facts: NightJournalFacts,
  userIds: string[],
  memory: EditorialMemory,
  book: CodeBook,
): PersonalPacket {
  const visible = new Set(userIds);
  const sc = (v: unknown) => scrubValue(v, facts, book, visible);
  const featured = new Set(facts.rubriques.flatMap((r) => r.joueurs));
  const joueurs = userIds.map((id) => {
    const p = facts.joueurs[id];
    return {
      code: book.codeOf.get(id)!,
      scenario: p.scenario,
      points_nuit: p.points,
      bons_vainqueurs: p.bonsVainqueurs,
      pronos: sc(p.pronos),
      bonus: sc(p.bonus),
      bonus_competition: sc(p.bonusCompetition),
      // `rang.total` des faits = total de points du joueur. Renommé pour le
      // modèle : au premier essai réel (18/12/2026) il l'a lu comme le nombre
      // de classés (« 6e place sur 15 »).
      rang: p.rang ? { position: p.rang.rang, ex_aequo: p.rang.exAequo, total_points_competition: p.rang.total } : null,
      rang_avant: p.rangAvant,
      evolution: p.evolution,
      premier_classement: p.premierClassement,
      retard_sur_devant: p.retardSurDevant,
      retard_sur_leader: p.retardSurLeader,
      cite_dans_la_ligue: featured.has(id) && p.mentionnable,
    };
  });
  const common = {
    competition: facts.competition.label,
    theme: facts.competition.theme,
    date_parution: facts.dateParution,
    resultats: facts.collectif.matchs.map((m) => m.score),
    prochain_match: facts.collectif.prochainMatch,
  };
  const memoryVisible = new Set<string>();
  const packet = { ...common, deja_publie: memoryView(memory, facts, book, memoryVisible), joueurs };
  const numbersByCode = new Map(joueurs.map((j) => [j.code, numbersOf(j)] as const));
  return { packet, numbersByCode, commonNumbers: numbersOf(common) };
}

/** Remet les jetons {{u:uuid}} à la place des codes (codes déjà validés). */
export function decodeCodes(text: string, book: CodeBook): string {
  return text.replace(CODE_RE, (code) => {
    const id = book.idOf.get(code);
    return id ? makeToken(id) : code;
  });
}
