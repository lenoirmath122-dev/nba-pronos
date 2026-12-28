import "server-only";
import { nonEmptyTextBlock } from "./systemBlocks";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { STAT_CODES, STAT_LABELS_FR } from "./statCodes";
import { recordAnthropicUsage, STRUCTURE_MAX_TOKENS } from "./usageTracking";
import { applyInclusiveThreshold, checkedInclusive, INCLUSIVE_DESCRIPTION } from "./inclusiveThreshold";

// Chantier "5 majeur / banc" (24/08/2026, GAPS_OUVERTS.md) -- schéma
// SÉPARÉ de structureBet.ts, même patron que structurePeriodBet.ts (voir
// sa docstring pour le POURQUOI : le schéma partagé est au plafond de
// complexité accepté par l'API Claude, tout nouveau type de pari passe
// désormais par un schéma dédié routé en amont par mot-clé, jamais par un
// 8e/9e bet_subject dans le schéma existant).
//
// Portée v1 : STARTERS_SUM (somme des titulaires vs seuil), BENCH_SUM
// (total équipe moins titulaires vs seuil), STARTERS_SHARE (part du total
// équipe marquée par les titulaires). PAS "10 titulaires marquent chacun
// 8+" (ET individuel sur 10 joueurs -- relève du comptage roster-wide,
// chantier séparé, GAPS_OUVERTS.md).
const RosterSplitBetStructurationSchema = z.object({
  calculable: z
    .boolean()
    .describe(
      "true si ce texte porte sur le 5 majeur (titulaires) OU le banc (remplaçants) d'UNE équipe précise, ou les compare à ceux de l'adversaire, avec " +
        "tous les champs de roster_split_bet requis remplis. false sinon -- ne force jamais une extraction incertaine.",
    ),
  bet_subject: z
    .enum(["ROSTER_SPLIT"])
    .nullable()
    .describe("\"ROSTER_SPLIT\" si calculable=true, sinon null."),
  roster_split_bet: z
    .object({
      kind: z
        .enum(["STARTERS_SUM", "BENCH_SUM", "STARTERS_SHARE", "STARTERS_VS", "BENCH_VS"])
        .describe(
          "STARTERS_SUM : somme d'une stat pour les 5 titulaires (\"le 5 majeur marque au moins 85 points\"). " +
            "BENCH_SUM : somme d'une stat pour le banc/les remplaçants (\"le banc marque moins de 10 points\"). " +
            "STARTERS_SHARE : part du total de l'équipe marquée par les titulaires (\"le 5 majeur marque plus de " +
            "68% des points totaux de l'équipe\") -- threshold est alors une FRACTION 0-1, pas une valeur brute. " +
            "BENCH_VS : le banc d'une équipe comparé au banc de L'AUTRE équipe ; STARTERS_VS : un 5 majeur comparé à " +
            "l'autre 5 majeur -- threshold est alors le MULTIPLICATEUR (1 sans facteur, 2 pour \"2 fois plus\").",
        ),
      team: z.enum(["team1", "team2"]).describe("Équipe dont le 5 majeur/banc est visé. Pour BENCH_VS/STARTERS_VS : celle qui est comparée à l'autre (le sujet de la phrase)."),
      stat: z
        .enum(STAT_CODES as [string, ...string[]])
        .describe("Stat comptée concernée (pts le plus courant, mais reb/ast/etc valides aussi)."),
      threshold: z
        .number()
        .describe("Seuil. Pour STARTERS_SHARE : fraction 0-1 (ex. 68% -> 0.68), pas 68. Pour BENCH_VS/STARTERS_VS : multiplicateur, 1 par défaut."),
      comparison: z.enum(["OVER", "UNDER"]),
      inclusive: z.boolean().describe(INCLUSIVE_DESCRIPTION),
    })
    .nullable()
    .describe("Rempli seulement si calculable=true, sinon null."),
  reasoning: z
    .string()
    .describe("Explication TRÈS COURTE (10-15 mots), pour trace/debug admin, pas pour le joueur."),
});

export type RosterSplitBetStructuration = z.infer<typeof RosterSplitBetStructurationSchema>;

/** Multiplicateur strict (> ou <) : « au moins 2 fois plus » accepte exactement le double. */
export function versusMultiplier(
  bet: { threshold: number; comparison: "OVER" | "UNDER"; inclusive: boolean },
  text: string,
): number {
  if (!checkedInclusive(text, bet.threshold, bet.comparison, bet.inclusive)) return bet.threshold;
  return bet.comparison === "OVER" ? bet.threshold - 1e-6 : bet.threshold + 1e-6;
}

function buildStaticSystemText(): string {
  const statList = STAT_CODES.map((code) => `- "${code}" : ${STAT_LABELS_FR[code]}`).join("\n");
  return (
    "Tu structures des paris personnalisés NBA écrits en texte libre par des joueurs d'une ligue entre amis, " +
    "pour un calcul de probabilité automatique. On t'a déjà présélectionné ce texte comme RESSEMBLANT à un pari " +
    "sur le 5 majeur (titulaires) ou le banc (remplaçants) d'UNE équipe -- ton rôle est de confirmer et " +
    "structurer, ou de rejeter (calculable=false) si ce n'est finalement pas le cas. TOUJOURS pour UN match " +
    "précis, une seule équipe visée, sauf si le pari COMPARE les 2 bancs ou les 2 cinq majeurs entre eux. " +
    "ADDITIONNER les deux équipes (\"les titulaires des deux équipes\") n'est pas géré : calculable=false.\n\n" +
    "Stats valides :\n" + statList + "\n\n" +
    "Exemples calculable=true : \"Le cinq majeur des Knicks marque plus de 68% des points totaux de l'équipe\" " +
    "(kind=STARTERS_SHARE, team=Knicks, stat=pts, threshold=0.68, comparison=OVER, inclusive=false),\"Le banc de Detroit marque " +
    "strictement moins de 10 points\" (kind=BENCH_SUM, team=Detroit, stat=pts, threshold=10, comparison=UNDER, inclusive=false)," +
    "\"Le 5 majeur des Lakers marque plus de 85 points au total\" (kind=STARTERS_SUM, team=Lakers, stat=pts, " +
    "threshold=85, comparison=OVER, inclusive=false), \"Le banc des Suns marque plus que le banc du Jazz\" (kind=BENCH_VS, " +
    "team=Suns, stat=pts, threshold=1, comparison=OVER, inclusive=false), \"Le 5 majeur des Knicks marque plus de 2 fois plus " +
    "que celui des Pistons\" (kind=STARTERS_VS, team=Knicks, stat=pts, threshold=2, comparison=OVER, inclusive=false). \"au moins N\"/\"N ou plus\"/\"N ou moins\" = inclusive=true avec " +
    "threshold=N (jamais de N-1 de ta part).\n\n" +
    "Exemples calculable=false : \"les titulaires des deux équipes marquent plus de 70% du total du match\" " +
    "(2 équipes additionnées, non géré) ; le banc d'une équipe comparé au 5 majeur (non géré) ; \"les 10 joueurs titulaires marquent chacun plus de 8 points\" (condition " +
    "INDIVIDUELLE sur chaque titulaire, pas une somme -- non géré) ; toute formulation qui ne nomme pas " +
    "clairement \"le 5 majeur\"/\"les titulaires\"/\"le banc\"/\"les remplaçants\" d'une équipe précise."
  );
}

function buildDynamicSystemText(teamNames: [string, string] | null): string {
  if (!teamNames) return "";
  return `\n\nCe pari concerne un match entre **team1 = ${teamNames[0]}** et **team2 = ${teamNames[1]}**.`;
}

/** Même contrat/patron que structureBet()/structurePeriodBet() (modèle,
 *  cache de prompt). Appelée UNIQUEMENT quand ROSTER_SPLIT_KEYWORD_REGEX
 *  (structureAndScoreBet.ts) matche le texte du pari -- jamais en plus de
 *  structureBet(), toujours à la place. */
export async function structureRosterSplitBet(
  description: string,
  teamNames: [string, string] | null = null,
  model = "claude-sonnet-5",
): Promise<RosterSplitBetStructuration | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return null;
  }

  const client = new Anthropic({ apiKey });

  try {
    const response = await client.messages.parse({
      model,
      max_tokens: STRUCTURE_MAX_TOKENS,
      system: [
        { type: "text", text: buildStaticSystemText(), cache_control: { type: "ephemeral" } },
        // Omis si vide : l\'API refuse un bloc texte vide (voir systemBlocks.ts).
        ...nonEmptyTextBlock(buildDynamicSystemText(teamNames)),
      ],
      messages: [{ role: "user", content: `Pari à structurer : "${description}"` }],
      output_config: { format: zodOutputFormat(RosterSplitBetStructurationSchema) },
    });
    await recordAnthropicUsage("structureRosterSplitBet", model, response.usage);
    const parsed = response.parsed_output;
    const rsb = parsed?.roster_split_bet;
    if (!parsed || !rsb) return parsed;
    // Part ou multiplicateur : pas un nombre entier, « au moins 2 fois » ne devient pas « plus d'une fois ».
    if (rsb.kind === "BENCH_VS" || rsb.kind === "STARTERS_VS") {
      return { ...parsed, roster_split_bet: { ...rsb, threshold: versusMultiplier(rsb, description) } };
    }
    const stats = rsb.kind === "STARTERS_SHARE" ? ["fg"] : [rsb.stat];
    return { ...parsed, roster_split_bet: { ...rsb, threshold: applyInclusiveThreshold(rsb.threshold, rsb.comparison, rsb.inclusive, stats, description) as number } };
  } catch (err) {
    console.error("structureRosterSplitBet : appel IA en échec", err);
    return null;
  }
}
