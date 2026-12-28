import "server-only";
import { nonEmptyTextBlock } from "./systemBlocks";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { STAT_CODES, STAT_LABELS_FR, NO_THRESHOLD_STATS } from "./statCodes";
import { PERIOD_CODES, PERIOD_LABELS_FR, PERIOD_OUTCOME_KINDS, PERIOD_OUTCOME_LABELS_FR, NO_THRESHOLD_PERIOD_OUTCOMES } from "./periodStatCodes";
import type { KnownRosters } from "./roster";
import { recordAnthropicUsage, STRUCTURE_MAX_TOKENS } from "./usageTracking";
import { applyInclusiveThreshold, INCLUSIVE_DESCRIPTION, thresholdWording } from "./inclusiveThreshold";

// Chantier "pari période" (24/08/2026, GAPS_OUVERTS.md) -- schéma SÉPARÉ de
// structureBet.ts, pas un 7e bet_subject dans le schéma existant. Découvert
// en testant en conditions réelles : le schéma principal (PLAYER/TEAM_STAT/
// MATCH_TOTAL/COMPARISON/COMBO) est déjà au plafond de complexité accepté
// par l'API Claude pour les sorties structurées -- y ajouter `period_bet`
// (même après avoir factorisé les enums répétés en instances Zod partagées,
// $ref-dédupliquées) fait échouer TOUS les paris avec "compiled grammar is
// too large", pas seulement PERIOD (reproduit avec de vrais appels API,
// y compris sur un pari overtime n'ayant rien à voir avec PERIOD/period_bet).
//
// Décidé avec l'utilisateur (24/08/2026) : PAS de 2e appel en repli quand le
// 1er échoue (ça coupleraait le coût de PERIOD à TOUTE la population de
// paris déjà/futurs non calculables, pas mesurable ni borné) -- à la place,
// routage EN AMONT par mot-clé (cf. PERIOD_KEYWORD_REGEX dans
// structureAndScoreBet.ts) : un texte qui ressemble à un pari période
// n'appelle QUE ce schéma-ci (jamais les deux), un texte qui n'y ressemble
// pas n'appelle QUE structureBet.ts (comportement byte-for-byte inchangé,
// AUCUNE régression possible sur les 5 types déjà en prod). Un pari période
// mal détecté par le mot-clé retombe sur structureBet.ts -> calculable=false
// -> file de validation manuelle admin, même filet de sécurité que tout
// autre cas non géré aujourd'hui, pas une réponse fausse.
//
// Généralisation explicitement écartée pour les 5 autres bet_subject : leur
// distinction est SÉMANTIQUE (comparaison vs seuil fixe vs somme de
// conditions), pas lexicale -- un mot-clé ne peut pas les séparer de façon
// fiable ("Tatum marque plus de points que Booker" vs "Tatum marque plus de
// 25 points" partagent les mêmes mots), contrairement au vocabulaire
// temporel de PERIOD (quart-temps/mi-temps), nettement moins ambigu.
const PeriodBetStructurationSchema = z.object({
  calculable: z
    .boolean()
    .describe(
      "true si ce texte est bien un pari sur un quart-temps/une mi-temps précis (équipe ou joueur), avec tous " +
        "les champs de period_bet requis remplis. false pour tout le reste (y compris \"va en prolongation\", qui " +
        "n'est PAS un pari période) -- ne force jamais une extraction incertaine.",
    ),
  bet_subject: z
    .enum(["PERIOD"])
    .nullable()
    .describe("\"PERIOD\" si calculable=true, sinon null."),
  period_bet: z
    .object({
      period: z
        .enum(PERIOD_CODES as [string, ...string[]])
        .nullable()
        .describe(
          "Q1-Q4 = un quart-temps précis. H1/H2 = une mi-temps (2 quarts-temps combinés). null uniquement pour " +
            "outcome_kind=QUARTERS_WON_COUNT/TEAM_POINTS_EACH_QUARTER/LEADS_EACH_QUARTER (porte sur les 4 quarts-temps du match entier, aucune période unique).",
        ),
      outcome_kind: z
        .enum(PERIOD_OUTCOME_KINDS as [string, ...string[]])
        .nullable()
        .describe(
          "null si `player` est rempli (pari joueur+période -- toujours un seuil simple sur player_stat, pas de " +
            "outcome_kind). Sinon un des types équipe listés plus haut dans les instructions.",
        ),
      team: z
        .enum(["team1", "team2"])
        .nullable()
        .describe("Équipe visée par le pari (pour TEAM_MARGIN : l'équipe dont on décrit l'écart). null pour MARGIN/TOTAL_POINTS (résultat symétrique) ou si `player` est rempli."),
      player: z
        .string()
        .nullable()
        .describe(
          "Nom du joueur si ce pari porte sur UN joueur précis pendant cette période plutôt que sur une équipe " +
            "(ex. \"3 contres en 1ère mi-temps pour Untel\") -- alors team et outcome_kind restent null, et " +
            "player_stat/threshold/comparison portent la condition. Orthographe standard NBA.",
        ),
      player_stat: z
        .enum(STAT_CODES as [string, ...string[]])
        .nullable()
        .describe("Stat JOUEUR concernée, uniquement si `player` est rempli, sinon null."),
      exact_count: z
        .boolean()
        .nullable()
        .describe("QUARTERS_WON_COUNT uniquement : true seulement si \"exactement N\", \"uniquement N\", \"seulement N\" ou \"N sur 4\" quarts-temps, sinon null (seuil normal via threshold/comparison, \"au moins N\")."),
      threshold: z.number().nullable().describe("null pour QUARTER_WINNER/HALF_WINNER/LEADS_EACH_QUARTER (probabilité directe). Négatif possible pour TEAM_MARGIN (équipe menée)."),
      comparison: z
        .enum(["OVER", "UNDER"])
        .nullable()
        .describe(
          "null pour QUARTER_WINNER/HALF_WINNER/LEADS_EACH_QUARTER. Pour LEADS_HALF_RESULT : OVER = l'équipe qui mène à la mi-temps " +
            "gagne le match, UNDER = elle perd.",
        ),
      inclusive: z.boolean().describe(INCLUSIVE_DESCRIPTION),
    })
    .nullable()
    .describe("Rempli seulement si calculable=true, sinon null."),
  mixed_combo: z
    .boolean()
    .describe(
      "true UNIQUEMENT si le pari est un ET qui mêle une condition sur une période/un résultat de quarts-temps ET " +
        "une AUTRE condition indépendante (stat d'équipe ou de joueur sur le match entier, vainqueur du match, autre " +
        "période) -- ex. \"tirent à plus de 32% à 3 points ET remportent les 4 quarts-temps\", ou \"gagne Q1 et Q2, " +
        "perd Q3, gagne Q4\" (enchaînement de périodes précises). Dans ce cas " +
        "calculable=false (un autre service le structure). false pour tout le reste, y compris \"mène à la mi-temps " +
        "ET gagne/perd le match\" (un seul LEADS_HALF_RESULT, calculable=true).",
    ),
  reasoning: z
    .string()
    .describe("Explication TRÈS COURTE (10-15 mots), pour trace/debug admin, pas pour le joueur."),
});

export type PeriodBetStructuration = z.infer<typeof PeriodBetStructurationSchema>;

function buildStaticSystemText(): string {
  const statList = STAT_CODES.map((code) => `- "${code}" : ${STAT_LABELS_FR[code]}${NO_THRESHOLD_STATS.has(code) ? " (pas de seuil, probabilité directe)" : ""}`).join("\n");
  const periodOutcomeList = PERIOD_OUTCOME_KINDS.map((code) => `"${code}" (${PERIOD_OUTCOME_LABELS_FR[code]}${NO_THRESHOLD_PERIOD_OUTCOMES.has(code) ? ", pas de seuil, probabilité directe" : ""})`).join(", ");
  const periodList = PERIOD_CODES.map((code) => `"${code}" (${PERIOD_LABELS_FR[code]})`).join(", ");
  return (
    "Tu structures des paris personnalisés NBA écrits en texte libre par des joueurs d'une ligue entre amis, " +
    "pour un calcul de probabilité automatique. On t'a déjà présélectionné ce texte comme RESSEMBLANT à un pari " +
    "sur un quart-temps ou une mi-temps précis -- ton rôle est de confirmer et structurer, ou de rejeter " +
    "(calculable=false) si ce n'est finalement pas le cas. TOUJOURS pour UN match précis (jamais une somme sur " +
    "plusieurs matchs d'une série).\n\n" +
    "Deux formes : (a) ÉQUIPE -- un des types de résultat suivants, avec `team` rempli sauf pour MARGIN/" +
    "TOTAL_POINTS (symétriques) : " + periodOutcomeList + ". Périodes valides : " + periodList + ". (b) JOUEUR -- " +
    "une stat JOUEUR normale limitée à cette période (remplis `player`+`player_stat`, laisse `team`/`outcome_kind` " +
    "à null), une des stats suivantes :\n" + statList + "\n\n" +
    "Exemples calculable=true : \"Minnesota mène à la mi-temps et Denver gagne le match\" (LEADS_HALF_RESULT, " +
    "period=H1, team=Minnesota, comparison=UNDER -- Minnesota mène mais perd), \"l'équipe qui mène au début du 4e " +
    "quart perd le match\" (LEADS_HALF_RESULT, period=Q3 -- \"au début du 4e quart\" = le score CUMULÉ à la FIN " +
    "du 3e quart, pas le 4e quart lui-même ; team=l'équipe qui mène, comparison=UNDER), \"les Knicks gagnent au moins 2 " +
    "quarts-temps\" (QUARTERS_WON_COUNT, period=null -- match entier, team=Knicks, threshold=2, comparison=OVER, inclusive=true), " +
    "\"Orlando perd le 3e quart-temps\" (QUARTER_WINNER, period=Q3, team=Orlando adversaire -- décris la proba " +
    "que l'AUTRE équipe gagne ce quart), \"l'écart à la mi-temps est de 5 points ou moins\" (MARGIN, period=H1, " +
    "team=null, threshold=5, comparison=UNDER, inclusive=true), \"les Jazz se prennent 10 points à la mi-temps\" / \"les Jazz sont menés de 10 points ou plus à la " +
    "mi-temps\" (TEAM_MARGIN, period=H1, team=Jazz, threshold=-10, comparison=UNDER, inclusive=true), \"Denver mène de 5 points ou " +
    "plus à la mi-temps\" (TEAM_MARGIN, period=H1, team=Denver, threshold=5, comparison=OVER, inclusive=true) -- TEAM_MARGIN = écart " +
    "SIGNÉ, dès que le pari dit QUI mène ou QUI est mené ; MARGIN reste pour un écart sans équipe, \"moins de 45 points combinés au 4e quart-temps\" (TOTAL_POINTS, " +
    "period=Q4, threshold=45, comparison=UNDER, inclusive=false),\"San Antonio marque plus de 60% de ses points totaux en 2ème " +
    "mi-temps\" (POINT_SHARE_PCT, period=H2, team=San Antonio, threshold=0.6, comparison=OVER), " +
    "\"San Antonio marque plus de 50 pts à la mi-temps\" (TEAM_POINTS, period=H1, team=San Antonio, threshold=50, " +
    "comparison=OVER, inclusive=false -- les points d'UNE équipe ; TOTAL_POINTS = les 2 équipes additionnées), " +
    "\"Golden State marque minimum 27pts par quart-temps\" / \"dans chaque quart-temps\" (TEAM_POINTS_EACH_QUARTER, period=null, " +
    "team=Golden State, threshold=27, comparison=OVER, inclusive=true), \"Boston mène à chaque quart-temps\" / \"est devant à la " +
    "fin de chaque quart-temps\" (LEADS_EACH_QUARTER, period=null, team=Boston -- score CUMULÉ ; à ne pas confondre avec " +
    "GAGNER / REMPORTER chaque quart-temps, marquer plus dans chacun = QUARTERS_WON_COUNT, threshold=4), \"3 contres en " +
    "1ère mi-temps pour Wembanyama\" (period=H1, player=\"Victor Wembanyama\", player_stat=\"blk\", threshold=3, " +
    "comparison=OVER, inclusive=true -- un nombre nu vaut « au moins »). \"au moins N\"/\"N ou plus\"/\"N ou moins\" = inclusive=true avec threshold=N " +
    "(jamais de N-1 de ta part).\n\n" +
    "Exemples calculable=false : un pari sur la prolongation (\"le match ira en prolongation\") -- pas un pari " +
    "période, un autre service s'en charge, ne l'accepte JAMAIS ici même s'il mentionne un quart-temps en " +
    "passant ; un pourcentage des points totaux d'un JOUEUR (pas d'une équipe) sur une période (ex. \"Wembanyama " +
    "marque plus de 40% de ses points totaux au 4e quart-temps\") -- non géré, différent d'un seuil simple sur " +
    "une stat ; un total cumulé sur plusieurs matchs d'une série ; une formulation trop vague ou hors-terrain ; " +
    "un pari COMPOSÉ mélangeant un seuil de stat ET un résultat de période (ex. \"Les Knicks tirent à plus de " +
    "32% à 3 points ET remportent les 4 quarts-temps\") -- ne structure JAMAIS seulement une moitié de ce genre " +
    "de pari : calculable=false ET mixed_combo=true (un autre service prend le relais). Même chose pour un " +
    "ENCHAÎNEMENT de résultats sur plusieurs périodes PRÉCISES (ex. \"Minnesota gagne les deux premiers quarts-temps, " +
    "perd le troisième mais gagne le dernier\", \"Milwaukee ne gagne que le premier quart-temps\") : calculable=false " +
    "ET mixed_combo=true. Ne mets mixed_combo=true que pour ces deux cas, jamais pour un pari période simple, ni " +
    "pour un LEADS_HALF_RESULT, ni pour un simple NOMBRE de quarts-temps remportés (QUARTERS_WON_COUNT, ex. \"gagne " +
    "les 4 quarts-temps\", \"au moins 2 quarts-temps\")." +
    // Règle de vérification de présence déplacée ici (03/09/2026, optimisation
    // coût, même geste que structureBet.ts) -- texte identique à chaque
    // appel, donc mis en cache plutôt que payé en clair à chaque appel.
    "\n\nVérification de présence au match : chaque pari précise plus bas les 2 équipes concernées (team1/team2), " +
    "éventuellement accompagnées d'un ROSTER réel (joueurs ayant joué pour cette équipe dans les 30 derniers " +
    "jours -- lib/ai/roster.ts). Vérifie que le(s) joueur(s) nommé(s) jouent actuellement pour l'une des 2 " +
    "équipes. Si un ROSTER est fourni, traite-le comme un signal FORT mais pas absolu : un joueur qui y figure " +
    "clairement (même avec une légère variante d'orthographe) est PRÉSENT, même si ta connaissance générale " +
    "suggère le contraire (cas d'un transfert récent). Si aucun ROSTER n'est fourni, ou si le joueur n'y figure " +
    "pas mais te semble par ailleurs clairement être un coéquipier actuel (liste possiblement incomplète), " +
    "base-toi sur ta connaissance des effectifs NBA réels. Si le joueur ne joue vraiment pour aucune des 2 " +
    "équipes, marque calculable=false. Corrige aussi l'orthographe du nom vers la convention standard NBA " +
    "(ex: \"Junior\" -> \"Jr.\")."
  );
}

/** Ne porte QUE des faits qui varient d'un appel à l'autre (noms d'équipes,
 *  listes ROSTER) -- l'explication de comment les utiliser vit dans le bloc
 *  statique (identique à chaque appel, donc mis en cache) depuis le
 *  03/09/2026. `rosters` : voir la docstring du bloc statique ci-dessus et
 *  celle de structureBet.ts (BUG-003 de l'audit du 03/09/2026) -- ici une
 *  mauvaise vérification pénalise plus fort (calculable=false direct, pas
 *  de not_in_match de repli comme le schéma principal), donc le bénéfice
 *  de la liste réelle est encore plus direct : évite de rejeter à tort un
 *  pari sur un joueur juste transféré. */
function buildDynamicSystemText(teamNames: [string, string] | null, rosters: KnownRosters | null): string {
  if (!teamNames) return "";
  let text = `\n\nCe pari concerne un match/une série entre **team1 = ${teamNames[0]}** et **team2 = ${teamNames[1]}**.`;
  if (rosters) {
    const team1List = rosters.team1.join(", ") || "aucun trouvé";
    const team2List = rosters.team2.join(", ") || "aucun trouvé";
    text += `\nROSTER team1 : ${team1List}.\nROSTER team2 : ${team2List}.`;
  }
  return text;
}

/** Même contrat/patron que structureBet() (modèle, cache de prompt) -- cf.
 *  sa docstring pour le détail des choix (Sonnet 5, cache_control ephemeral
 *  sur le bloc statique). Appelée UNIQUEMENT quand PERIOD_KEYWORD_REGEX
 *  (structureAndScoreBet.ts) matche le texte du pari -- jamais en plus de
 *  structureBet(), toujours à la place. */
export async function structurePeriodBet(
  description: string,
  teamNames: [string, string] | null = null,
  model = "claude-sonnet-5",
  rosters: KnownRosters | null = null,
): Promise<PeriodBetStructuration | null> {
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
        ...nonEmptyTextBlock(buildDynamicSystemText(teamNames, rosters)),
      ],
      messages: [{ role: "user", content: `Pari à structurer : "${description}"` }],
      output_config: { format: zodOutputFormat(PeriodBetStructurationSchema) },
    });
    await recordAnthropicUsage("structurePeriodBet", model, response.usage);
    const parsed = response.parsed_output;
    if (!parsed?.period_bet) return parsed;
    const raw = parsed.period_bet;
    // « gagne 3 quarts-temps » = 3 ou plus ; exactement 3 seulement si le texte le dit.
    const notExact =
      raw.exact_count === true && raw.threshold !== null && thresholdWording(description, raw.threshold) === "BARE";
    const pb = notExact ? { ...raw, exact_count: null, comparison: "OVER" as const, inclusive: true } : raw;
    const stats = pb.player_stat ? [pb.player_stat] : pb.outcome_kind === "POINT_SHARE_PCT" ? ["fg"] : [];
    return { ...parsed, period_bet: { ...pb, threshold: applyInclusiveThreshold(pb.threshold, pb.comparison, pb.inclusive, stats, description) } };
  } catch (err) {
    console.error("structurePeriodBet : appel IA en échec", err);
    return null;
  }
}
