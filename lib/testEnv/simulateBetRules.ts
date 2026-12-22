import type { StatCode } from "@/lib/ai/statCodes";
import type { BetCategory } from "@/lib/labels/bets";

// Évaluation SIMULÉE d'un bonus (version de test) : règles pures, sans IA ni
// micro-service, donc sans aucun coût. Reproduit les quatre issues réelles :
// calculé et validé, joueur absent du match, prono trop vague, file admin.

export type SimPlayer = {
  id: number;
  firstName: string;
  familyName: string;
  tricode: string;
  avg: Partial<Record<StatCode, number>>;
};
export type SimContext = {
  /** Les deux équipes du match ou de la série. */
  teams: { id: string; name: string; tricode: string }[];
  players: SimPlayer[];
  scope: "MATCH" | "SERIES";
};

export type SimResult =
  | {
      kind: "CALCULATED";
      proba: number;
      category: BetCategory;
      player: SimPlayer | null;
      teamId: string | null;
      stat: StatCode | null;
      threshold: number | null;
      comparison: "OVER" | "UNDER" | null;
    }
  | { kind: "PLAYER_NOT_IN_MATCH"; player: SimPlayer }
  | { kind: "VAGUE"; question: string }
  | { kind: "ADMIN" };

const clean = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’']/g, " ");

const words = (text: string) => ` ${clean(text).replace(/[^a-z0-9%.,]+/g, " ").trim()} `;

const STATS: { code: StatCode; pattern: RegExp; spread: number }[] = [
  { code: "td", pattern: /\btriple double/, spread: 0 },
  { code: "dd", pattern: /\bdouble double/, spread: 0 },
  { code: "fg3m", pattern: /\b(3 ?points?|3 ?pts|trois points|tirs? primes?|paniers? a 3)\b/, spread: 1.6 },
  { code: "reb", pattern: /\b(rebonds?|rebs?|prend)\b/, spread: 3.2 },
  { code: "ast", pattern: /\b(passes?|assists?|caviars?)\b/, spread: 2.8 },
  { code: "stl", pattern: /\b(interceptions?|steals?)\b/, spread: 1.1 },
  { code: "blk", pattern: /\b(contres?|blocks?)\b/, spread: 1.1 },
  { code: "pts", pattern: /\b(points?|pts|marque|inscrit)\b/, spread: 7.5 },
];

/** Probabilité qu'une normale dépasse `limit`. */
function tail(mean: number, spread: number, limit: number): number {
  const z = (limit - mean) / spread;
  return 1 / (1 + Math.exp(1.7 * z));
}

const bounded = (p: number) => Math.round(Math.min(0.97, Math.max(0.02, p)) * 1000) / 1000;

export function evaluateBet(description: string, context: SimContext): SimResult {
  const text = words(description);
  const players = context.players.filter((p) => text.includes(` ${words(p.familyName).trim()} `));
  // Homonymes : le prénom départage quand il est écrit.
  const byFirstName = players.filter((p) => text.includes(` ${words(p.firstName).trim()} `));
  const inMatch = (p: SimPlayer) => context.teams.some((t) => t.tricode === p.tricode);
  const found = byFirstName.length > 0 ? byFirstName : players;
  const player = found.find(inMatch) ?? found[0] ?? null;
  const team =
    context.teams.find((t) => {
      const parts = words(t.name).trim().split(" ");
      return text.includes(` ${parts[parts.length - 1]} `) || text.includes(` ${parts.slice(0, -1).join(" ")} `);
    }) ?? null;

  // « 3 points » et « à 3 pts » désignent une stat, pas un seuil.
  const withoutThrees = text.replace(/\b(a|paniers?|tirs?|shoots?) (a )?3 ?(points?|pts)\b/g, " fg3m ");
  const number = withoutThrees.match(/\d+(?:[.,]\d+)?/);
  const threshold = number ? Number(number[0].replace(",", ".")) : null;
  const under = /\b(moins de|sous les|en dessous|maximum|max)\b/.test(text);
  const strict = /\b(plus de|moins de|depasse)\b/.test(text);
  const comparison = under ? "UNDER" : "OVER";
  const stat = withoutThrees.includes(" fg3m ") ? STATS[2] : STATS.find((s) => s.pattern.test(text));

  if (context.scope === "SERIES") return { kind: "ADMIN" };

  if (player && !inMatch(player)) return { kind: "PLAYER_NOT_IN_MATCH", player };

  const others = found.filter((p) => p !== player && inMatch(p));
  const rival = players.find((p) => p !== player && inMatch(p) && !others.includes(p)) ?? others[0];
  if (player && rival && stat && threshold === null) {
    const mean = player.avg[stat.code] ?? 0;
    return {
      kind: "CALCULATED",
      proba: bounded(tail(mean - (rival.avg[stat.code] ?? 0), Math.max(stat.spread, 1) * 1.4, 0)),
      category: "HEAD_TO_HEAD",
      player,
      teamId: null,
      stat: stat.code,
      threshold: null,
      comparison: null,
    };
  }

  if (player && stat && (stat.code === "dd" || stat.code === "td")) {
    const near = (value: number | undefined) => tail(value ?? 0, 3, 10);
    const second = Math.max(near(player.avg.reb), near(player.avg.ast));
    const third = Math.min(near(player.avg.reb), near(player.avg.ast));
    const proba = stat.code === "dd" ? second : second * third;
    return {
      kind: "CALCULATED", proba: bounded(proba), category: "PLAYER_PROP", player, teamId: null,
      stat: stat.code, threshold: null, comparison: null,
    };
  }

  if (player && stat && threshold !== null) {
    const mean = player.avg[stat.code] ?? 0;
    // Demi-point de continuité : « au moins 30 » et « plus de 29 » se valent.
    const limit = under === strict ? threshold - 0.5 : threshold + 0.5;
    const over = tail(mean, stat.spread, limit);
    return {
      kind: "CALCULATED", proba: bounded(under ? 1 - over : over), category: "PLAYER_PROP", player, teamId: null,
      stat: stat.code, threshold, comparison,
    };
  }

  if (/\b(prolongations?|overtime)\b/.test(text)) {
    return {
      kind: "CALCULATED", proba: 0.06, category: "GAME_EVENT", player: null, teamId: null,
      stat: null, threshold: null, comparison: null,
    };
  }

  // Total des deux équipes : un seuil au-delà de 150 points.
  if (threshold !== null && threshold >= 150 && !player) {
    const over = tail(224, 17, threshold);
    return {
      kind: "CALCULATED", proba: bounded(under ? 1 - over : over), category: "SCORE_TOTAL", player: null, teamId: null,
      stat: "pts", threshold, comparison,
    };
  }

  if (team && threshold !== null && /\b(gagne|gagnent|bat|battent|remporte|ecart)\b/.test(text)) {
    return {
      kind: "CALCULATED", proba: bounded(tail(1, 12, threshold)), category: "TEAM_PROP", player: null, teamId: team.id,
      stat: null, threshold, comparison,
    };
  }
  if (team && threshold !== null && stat?.code === "pts") {
    const over = tail(112, 11, threshold);
    return {
      kind: "CALCULATED", proba: bounded(under ? 1 - over : over), category: "TEAM_PROP", player: null, teamId: team.id,
      stat: "pts", threshold, comparison,
    };
  }

  if (!player && !team && stat) {
    return { kind: "VAGUE", question: "De quel joueur ou de quelle équipe parles-tu ?" };
  }
  if (player && !stat) {
    return { kind: "VAGUE", question: `Quelle statistique de ${player.firstName} ${player.familyName} vises-tu, et à partir de combien ?` };
  }
  if (player && stat && threshold === null) {
    return { kind: "VAGUE", question: `À partir de combien ton prono sur ${player.firstName} ${player.familyName} est-il gagné ?` };
  }
  return { kind: "ADMIN" };
}
