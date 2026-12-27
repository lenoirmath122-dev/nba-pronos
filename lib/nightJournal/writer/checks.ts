import { CODE_RE } from "./anonymize";

// Contrôles d'un texte généré avant de l'accepter. Un texte refusé est remplacé
// par son gabarit (le rédacteur ne lève jamais). Pur, sans I/O.

const MOTS_NOMBRES: Record<string, number> = {
  deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  treize: 13, quatorze: 14, quinze: 15, seize: 16, "dix-sept": 17, "dix-huit": 18, "dix-neuf": 19,
  vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100,
};

/** Argent réel (« pari », « parier », « miser » sont permis) et « jour de Noël » (on dit Christmas Day). */
const FORBIDDEN_RE = /(?<![\p{L}])(euros?|dollars?|cagnottes?|argent|jour de no[eë]l)(?![\p{L}])|[€$]/giu;
const CHRISTMAS_DAY_RE = /christmas day/i;
const ANY_TOKEN_RE = /\{\{|\}\}/;
const LOOSE_CODE_RE = /joueur\s*\d/gi;

export const MAX_LENGTH = { titre: 160, chapeau: 400, intro: 900, texte: 1400, chute: 400, bilan: 500 } as const;

export type CheckContext = {
  /** Nombres autorisés (ceux du paquet, hors mémoire éditoriale). */
  allowedNumbers: ReadonlySet<number>;
  /** Codes « Joueur NN » que ce texte a le droit de citer. */
  allowedCodes: ReadonlySet<string>;
  /** Pseudos de joueurs qui ne doivent jamais apparaître en clair. */
  forbiddenLabels: readonly string[];
  /** date_parution (YYYY-MM-DD) : « Christmas Day » seulement un 25 ou 26/12. */
  dateParution: string;
};

/** Petits nombres toujours permis dans le récit d'un match (« les deux équipes », « 4e quart-temps »). */
export const MATCH_SMALL_NUMBERS = [1, 2, 3, 4] as const;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Liste des problèmes du texte (vide = accepté). */
export function checkText(text: string, field: keyof typeof MAX_LENGTH, ctx: CheckContext): string[] {
  const issues: string[] = [];
  const trimmed = text.trim();
  if (!trimmed) return ["texte vide"];
  if (trimmed.length > MAX_LENGTH[field]) issues.push(`${field} trop long (${trimmed.length} caractères)`);
  if (ANY_TOKEN_RE.test(text)) issues.push("jeton ou accolades dans la sortie");

  // Codes de joueurs : ceux du paquet seulement, bien formés.
  const codes = text.match(CODE_RE) ?? [];
  for (const code of new Set(codes)) if (!ctx.allowedCodes.has(code)) issues.push(`code non autorisé : ${code}`);
  if ((text.match(LOOSE_CODE_RE) ?? []).length > codes.length) issues.push("code de joueur mal formé");

  // Chiffres : tous dans le paquet (les codes sont retirés avant).
  const bare = text.replace(CODE_RE, " ");
  const unknown = new Set<number>();
  for (const m of bare.match(/\d+/g) ?? []) if (!ctx.allowedNumbers.has(Number(m))) unknown.add(Number(m));
  for (const w of bare.toLowerCase().match(/[\p{L}-]+/gu) ?? []) {
    // « quarante-sept » : chaque morceau compte (« dix-sept » existe tel quel dans la table).
    const parts = MOTS_NOMBRES[w] !== undefined ? [w] : w.split("-");
    for (const part of parts) {
      const n = MOTS_NOMBRES[part];
      if (n !== undefined && !ctx.allowedNumbers.has(n)) unknown.add(n);
    }
  }
  if (unknown.size) issues.push(`chiffres absents du paquet : ${[...unknown].join(", ")}`);

  const forbidden = new Set((text.match(FORBIDDEN_RE) ?? []).map((w) => w.toLowerCase()));
  if (forbidden.size) issues.push(`vocabulaire interdit : ${[...forbidden].join(", ")}`);

  const mmdd = ctx.dateParution.slice(5);
  if (CHRISTMAS_DAY_RE.test(text) && mmdd !== "12-25" && mmdd !== "12-26") issues.push("« Christmas Day » hors du 25 et 26/12");

  for (const label of ctx.forbiddenLabels) {
    if (label.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(label)}(?![\\p{L}\\p{N}])`, "iu").test(text)) {
      issues.push("pseudo de joueur en clair");
      break;
    }
  }
  return issues;
}
