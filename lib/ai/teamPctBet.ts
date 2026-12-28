// Lecture DÉTERMINISTE des paris « % de réussite d'une équipe » (05/12/2026,
// cas réel "Blazer à 32% de réussite à 3pts" parti en UNKNOWN_TYPE alors que
// /predict-team-pct sait le calculer). Pure, aucun appel IA.
//
// Volontairement étroite : le texte ENTIER doit être « équipe + N% + type de
// tir ». Le moindre mot en plus (autre condition, négation, « exactement »,
// nom qui n'est pas une des 2 équipes du match...) -> null, et le pari suit le
// chemin habituel (structureBet.ts). Règle du projet : « N% de réussite » se
// lit « au moins N % », jamais « exactement ».

import { resolveInclusiveComparison, type ThresholdComparison } from "./inclusiveThreshold";

export type TeamPctStat = "ft" | "fg" | "fg3" | "fg2";

export type TeamPctText = {
  /** Désignation de l'équipe telle qu'écrite, normalisée (minuscules, sans accents). */
  teamText: string;
  stat: TeamPctStat;
  /** Fraction 0-1, telle qu'écrite dans le texte (avant conversion en seuil strict). */
  threshold: number;
  comparison: ThresholdComparison;
};

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’ʼ`']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s.!?]+$/, "");
}

const SUBJECT_PREFIX = "(?:(?:l )?equipe (?:des |de |d |du )?|les |le |la |l )?";
const VERBS =
  "(?:(?:a|avec|est|sont|sera|seront|ont|aura|auront|fait|font|fera|feront|va|vont|tire|tirent|tirera|tireront|tirer|" +
  "shoote|shootent|shootera|shooteront|shooter|finit|finissent|finira|finiront|finir|termine|terminent|terminera|" +
  "termineront|terminer|reussit|reussissent|reussira|reussiront|realise|realisent|atteint|atteignent|atteindra|" +
  "atteindront|avoir|etre|un|une) )*";
const BEFORE_AT_LEAST = "au moins|au minimum|minimum|mini|min|>=|≥|\\+";
const BEFORE_OVER = "plus de|\\+ de|(?:depasse|depassent|depassera|depasseront)(?: les)?|superieur a|>";
const BEFORE_AT_MOST = "au plus|au maximum|maximum|maxi|max|<=|≤";
const BEFORE_UNDER = "moins de|inferieur a|<";
const AFTER_AT_LEAST = "ou plus|et plus|\\+|au moins|au minimum|minimum|mini|min";
const AFTER_AT_MOST = "ou moins|au plus|au maximum|maximum|maxi|max";

const THREE = "(?:3|trois)(?: |-)?(?:points?|pts?)?";
const TWO = "(?:2|deux)(?: |-)?(?:points?|pts?)";
const STAT_PATTERNS: [TeamPctStat, string][] = [
  [
    "fg3",
    `(?:(?:a|au|aux) ${THREE}|(?:aux? |sur (?:les |ses )?)(?:tirs?|shoots?|paniers?) (?:a|de) ${THREE}|` +
      "(?:de )?derriere l ?arc|de loin|a longue distance)",
  ],
  ["fg2", `(?:(?:a|au|aux) ${TWO}|(?:aux? |sur (?:les |ses )?)(?:tirs?|shoots?|paniers?) (?:a|de) ${TWO})`],
  ["ft", "(?:aux? |sur (?:les |ses )?)(?:lancers?(?: |-)francs?|lf)"],
  ["fg", "(?:aux? |sur (?:les |ses )?)(?:tirs?|shoots?)(?: dans le jeu)?"],
];

const BET_REGEX = new RegExp(
  `^${SUBJECT_PREFIX}(?<team>[a-z0-9]+(?:[ -][a-z0-9]+){0,3}?) ${VERBS}` +
    `(?:(?<before>${BEFORE_AT_LEAST}|${BEFORE_OVER}|${BEFORE_AT_MOST}|${BEFORE_UNDER}) ?)?` +
    "(?<num>\\d{1,3}(?:[.,]\\d+)?) ?(?:%|pour ?cents?)" +
    `(?: ?(?<after>${AFTER_AT_LEAST}|${AFTER_AT_MOST}))?` +
    "(?: (?:de |d |en )(?:reussite|adresse))?" +
    ` (?:${STAT_PATTERNS.map(([stat, pattern]) => `(?<${stat}>${pattern})`).join("|")})` +
    "(?: (?:dans|sur|pendant|durant) (?:le|ce) match| ce soir)?$",
);

const matches = (value: string, alternatives: string) => new RegExp(`^(?:${alternatives})$`).test(value);

function comparisonOf(before: string | undefined, after: string | undefined): ThresholdComparison | null {
  let fromBefore: ThresholdComparison | null = null;
  if (before) {
    if (matches(before, BEFORE_AT_LEAST)) fromBefore = "AT_LEAST";
    else if (matches(before, BEFORE_OVER)) fromBefore = "OVER";
    else if (matches(before, BEFORE_AT_MOST)) fromBefore = "AT_MOST";
    else fromBefore = "UNDER";
  }
  const fromAfter: ThresholdComparison | null = after
    ? matches(after, AFTER_AT_LEAST)
      ? "AT_LEAST"
      : "AT_MOST"
    : null;
  if (fromBefore && fromAfter && fromBefore !== fromAfter) return null; // contradictoire : à l'IA
  return fromBefore ?? fromAfter ?? "AT_LEAST";
}

export function parseTeamPctBet(description: string): TeamPctText | null {
  const groups = BET_REGEX.exec(normalize(description))?.groups;
  if (!groups) return null;
  const percent = Number(groups.num.replace(",", "."));
  if (!(percent > 0 && percent <= 100)) return null;
  const comparison = comparisonOf(groups.before, groups.after);
  const stat = STAT_PATTERNS.find(([code]) => groups[code])?.[0];
  if (!comparison || !stat) return null;
  return { teamText: groups.team, stat, threshold: percent / 100, comparison };
}

const EXTRA_NICKNAMES: Record<string, string[]> = {
  "76ers": ["sixers"],
  timberwolves: ["wolves"],
  cavaliers: ["cavs"],
  mavericks: ["mavs"],
};

/** Désignations acceptées : nom complet, ville, surnom (pluriel ou singulier). */
function teamAliases(teamName: string): Set<string> {
  const words = normalize(teamName).split(" ");
  const nicknameLength = words.slice(-2).join(" ") === "trail blazers" ? 2 : 1;
  const city = words.slice(0, -nicknameLength).join(" ");
  const last = words[words.length - 1];
  const nicknames = [words.slice(-nicknameLength).join(" "), last, ...(EXTRA_NICKNAMES[last] ?? [])];
  const singulars = nicknames.filter((n) => n.endsWith("s")).map((n) => n.slice(0, -1));
  const aliases = new Set([words.join(" "), ...nicknames, ...singulars]);
  if (city) {
    aliases.add(city);
    for (const n of [...nicknames, ...singulars]) aliases.add(`${city} ${n}`);
  }
  return aliases;
}

/** null si la désignation ne vise aucune des 2 équipes, ou les deux ("Los Angeles"). */
export function resolveTeamSide(teamText: string, teamNames: [string, string]): "team1" | "team2" | null {
  const wanted = normalize(teamText).replace(/-/g, " ");
  const first = teamAliases(teamNames[0]).has(wanted);
  const second = teamAliases(teamNames[1]).has(wanted);
  if (first === second) return null;
  return first ? "team1" : "team2";
}

/** Structuration équivalente à une réponse bet_subject=TEAM_STAT de
 *  structureBet() (seuil déjà strict), ou null si le texte ne s'y prête pas. */
export function structureTeamPctBet(description: string, teamNames: [string, string] | null) {
  const parsed = parseTeamPctBet(description);
  if (!parsed || !teamNames) return null;
  const team = resolveTeamSide(parsed.teamText, teamNames);
  if (!team) return null;
  const strict = resolveInclusiveComparison(parsed.threshold, parsed.comparison, [parsed.stat]);
  return {
    calculable: true,
    bet_subject: "TEAM_STAT" as const,
    player: null,
    team_stat: {
      team,
      stat: parsed.stat,
      threshold: strict.threshold as number,
      comparison: strict.comparison as "OVER" | "UNDER",
    },
    match_total: null,
    comparison_bet: null,
    combo_bet: null,
    reasoning: "% de réussite d'équipe, lu sans IA (teamPctBet.ts).",
  };
}
