// Les moteurs de probabilité et de résolution comparent en STRICT (`> seuil` pour
// OVER, `< seuil` pour UNDER, cf. resolveBetsShared.computeOutcome). Un texte
// « au moins 25 points » / « 25 ou plus » / « au plus 3 » est INCLUSIF : le modèle
// IA ne fait plus l'arithmétique, il renseigne `inclusive` et ce module convertit
// en seuil strict équivalent pour les stats entières (OVER N inclusif -> > N-1,
// UNDER N inclusif -> < N+1).

/** Stats non entières (fractions, minutes) : pas de « N-1 » possible, on décale d'un epsilon. */
const NON_INTEGER_STATS = new Set(["ft", "fg", "fg3", "fg2", "min"]);
const EPSILON = 1e-6;
const PERCENTAGE_STATS = new Set(["ft", "fg", "fg3", "fg2"]);

/** Les pourcentages sont stockés en fraction 0-1 ; le modèle écrit parfois 50 pour « 50 % ». */
function toFraction(threshold: number | null, stats: readonly string[]): number | null {
  if (threshold !== null && threshold > 1 && stats.some((s) => PERCENTAGE_STATS.has(s))) return threshold / 100;
  return threshold;
}

export function applyInclusiveThreshold(
  threshold: number | null,
  comparison: "OVER" | "UNDER" | null,
  inclusive: boolean | null | undefined,
  stats: readonly string[],
  /** Texte du joueur : corrige `inclusive` quand il est sans ambiguïté. */
  text?: string,
): number | null {
  threshold = toFraction(threshold, stats);
  inclusive = checkedInclusive(text, threshold, comparison, Boolean(inclusive));
  if (!inclusive || threshold === null || comparison === null) return threshold;
  // Stats non entières : une égalité exacte reste possible (1/2 aux lancers francs = 50 %). Le moteur
  // compare en strict, donc OVER N inclusif -> > N - epsilon (UNDER : < N + epsilon).
  if (stats.some((s) => NON_INTEGER_STATS.has(s))) {
    return comparison === "OVER" ? threshold - EPSILON : threshold + EPSILON;
  }
  // Stat entière avec seuil non entier (24,5) : strict et inclusif sont déjà équivalents.
  if (!Number.isInteger(threshold)) return threshold;
  return comparison === "OVER" ? threshold - 1 : threshold + 1;
}

/** À ajouter à toute consigne de seuil envoyée à l'IA. */
export const BARE_NUMBER_RULE =
  "Un nombre SEUL (\"marque 25 points\") ou précédé de + (\"+25 points\") veut dire N OU PLUS : inclusif. En revanche " +
  "\"plus de N\" et \"+ de N\" sont STRICTS (N ne suffit pas). Seuls \"exactement N\", \"pile N\", \"uniquement N\" et " +
  "\"N sur 4\" veulent dire exactement N.";

/** Description du champ `inclusive`, partagée par tous les schémas de structuration IA. */
export const INCLUSIVE_DESCRIPTION =
  "true si le texte est INCLUSIF sur le seuil : \"au moins N\", \"N+\", \"N ou plus\" (OVER), \"au plus N\", \"N ou moins\" " +
  "(UNDER). Mettre alors threshold = N tel qu'écrit dans le texte (le code convertit en seuil strict, ne fais AUCUN N-1 toi-même). " +
  "false pour \"plus de N\"/\"moins de N\"/\"supérieur à\" (déjà stricts) et pour tout pari sans seuil. " +
  BARE_NUMBER_RULE;

/** Variante sans champ supplémentaire (schéma structureBet, déjà au plafond de grammaire de l'API) :
 *  l'inclusivité est portée par la comparaison elle-même. */
export const THRESHOLD_COMPARISONS = ["OVER", "UNDER", "AT_LEAST", "AT_MOST"] as const;
export type ThresholdComparison = (typeof THRESHOLD_COMPARISONS)[number];

export const THRESHOLD_COMPARISON_DESCRIPTION =
  "OVER = strictement plus de N (plus de/supérieur à). UNDER = strictement moins de N. AT_LEAST = au moins N, N+, " +
  "N ou plus (inclusif). AT_MOST = au plus N, N ou moins (inclusif). threshold = N tel qu'écrit dans le texte, " +
  "jamais de N-1 ni N+1 de ta part (le code convertit). " +
  BARE_NUMBER_RULE;

export function resolveInclusiveComparison(
  threshold: number | null,
  comparison: ThresholdComparison | null,
  stats: readonly string[],
  text?: string,
): { threshold: number | null; comparison: "OVER" | "UNDER" | null } {
  if (comparison === null) return { threshold: toFraction(threshold, stats), comparison: null };
  const strict = comparison === "AT_LEAST" ? "OVER" : comparison === "AT_MOST" ? "UNDER" : comparison;
  const inclusive = comparison === "AT_LEAST" || comparison === "AT_MOST";
  return { threshold: applyInclusiveThreshold(threshold, strict, inclusive, stats, text), comparison: strict };
}

// --- Contrôle du seuil contre le texte du joueur ------------------------------
// Règle du jeu (28/12/2026) : « +25 », « 25+ » et « 25 » veulent dire 25 OU PLUS,
// « plus de 25 » veut dire 26 ou plus. L'IA applique la consigne, mais pas à tous les
// coups ; quand le texte est sans ambiguïté, c'est lui qui tranche.

export type ThresholdWording = "STRICT_OVER" | "INCLUSIVE_OVER" | "STRICT_UNDER" | "INCLUSIVE_UNDER" | "EXACT" | "BARE";

const NUMBER_WORDS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
  onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50,
};
const NUMBER = new RegExp(`(?<![\\p{L}\\d.,])(?:\\d+(?:[.,]\\d+)?|(?:${Object.keys(NUMBER_WORDS).join("|")})(?!\\p{L}))`, "gu");
const BEFORE: [RegExp, ThresholdWording][] = [
  [/(?:exactement|precisement|pile|uniquement|seulement)\s*$/, "EXACT"],
  [/(?:plus\s+d(?:e\s+|['’]\s*)|(?:plus|\+|mieux)\s+qu(?:e\s+|['’]\s*)|\+\s*de\s+|>\s*|superieure?s?\s+a\s+|au[- ]dessus\s+de\s+|au[- ]dela\s+de\s+|depass\p{L}*\s+(?:la\s+barre\s+)?(?:(?:les?|des?)\s+)?)$/u, "STRICT_OVER"],
  [/(?:moins\s+d(?:e\s+|['’]\s*)|moins\s+qu(?:e\s+|['’]\s*)|<\s*|-\s*de\s+|inferieure?s?\s+a\s+|(?:en|au)[- ]dessous\s+de\s+)$/, "STRICT_UNDER"],
  [/(?:au\s+moins|minimum(?:\s+de)?|a\s+partir\s+de|\+)\s*$/, "INCLUSIVE_OVER"],
  [/(?:au\s+plus|(?:au\s+)?maximum(?:\s+de)?|jusqu['’]a)\s*$/, "INCLUSIVE_UNDER"],
];
const AFTER: [RegExp, ThresholdWording][] = [
  [/^\s*(?:sur\s+(?:4|quatre)\b|pile\b|\p{L}*\s*exactement\b)/u, "EXACT"],
  [/^\s*(?:\+(?!\s*de\s)|(?:\p{L}+\s+)?(?:(?:ou|et)\s+plus|(?:au\s+)?minimum|au\s+moins)(?!\p{L}|\s+d))/u, "INCLUSIVE_OVER"],
  [/^\s*(?:\p{L}+\s+)?(?:(?:ou|et)\s+moins|(?:au\s+)?maximum)(?!\p{L}|\s+d)/u, "INCLUSIVE_UNDER"],
];
/** Nombres qui ne sont pas des seuils : le « 3 » d'un tir à 3 points, les « 4 » quarts, le 1er quart. */
const THREE_POINTERS =
  /(?<=(?:\ba|tirs?|paniers?|shoots?|ligne|(?:\d|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)(?:\s+de)?)\s+(?:a\s+)?)(?:3|trois)[\s-]*(?:points?|pts?)\b|\b3\s*-?\s*(?:pts?|pt%)(?=\s*%)|\b3\s+pts\s+(?=reussis|marques)/g;

/** Comment le texte introduit ce seuil, ou null s'il ne permet pas de trancher
 *  (nombre absent, ou présent plusieurs fois avec des formulations différentes). */
export function thresholdWording(text: string, threshold: number): ThresholdWording | null {
  const plain = text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[  ]/g, " ");
  const normalized = plain.replace(THREE_POINTERS, (m) => "#".repeat(m.length));
  const found = new Set<ThresholdWording>();
  for (const m of normalized.matchAll(NUMBER)) {
    const value = NUMBER_WORDS[m[0]] ?? Number(m[0].replace(",", "."));
    const before = normalized.slice(0, m.index);
    const after = normalized.slice(m.index + m[0].length);
    // « 1er », « les 2 équipes », « Q4 » : pas un seuil. Un pourcentage est stocké en fraction.
    if (/^(?:er|ere|e|eme|nd|nde)\b/.test(after)) continue;
    if (value !== threshold && !(/^\s*%/.test(after) && Math.abs(value / 100 - threshold) < 1e-9)) continue;
    const wording =
      BEFORE.find(([re]) => re.test(before))?.[1] ?? AFTER.find(([re]) => re.test(after))?.[1] ?? ("BARE" as const);
    if (wording === "BARE" && /(?:\bles|\baux|\bces|\bdes|\bq|\bqt|\bmatch)\s*$/.test(before)) continue;
    // « un joueur », « une équipe » : déterminant, sauf si un quantificateur le précède.
    if (wording === "BARE" && value === 1 && /^une?$/.test(m[0])) continue;
    // « plus de 25 points, 12 rebonds » : le quantificateur peut valoir pour la suite, l'IA tranche.
    if (wording === "BARE" && /(?:plus|moins|\+)\s+d(?:e\s|['’])/.test(before)) return null;
    found.add(wording);
  }
  return found.size === 1 ? [...found][0] : null;
}

/** Inclusivité corrigée d'après le texte. Ne change jamais le SENS choisi par l'IA (« ne
 *  marque pas 25 points » reste un UNDER) : seulement si N lui-même compte. */
export function checkedInclusive(
  text: string | undefined,
  threshold: number | null,
  comparison: "OVER" | "UNDER" | null,
  inclusive: boolean,
): boolean {
  if (!text || threshold === null || comparison === null) return inclusive;
  const wording = thresholdWording(text, threshold);
  if (comparison === "OVER") {
    if (wording === "STRICT_OVER") return false;
    if (wording === "INCLUSIVE_OVER" || wording === "BARE") return true;
  } else {
    if (wording === "STRICT_UNDER") return false;
    if (wording === "INCLUSIVE_UNDER") return true;
  }
  return inclusive;
}
