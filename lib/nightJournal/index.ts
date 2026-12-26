import { computeNightFacts } from "./facts";
import { buildBilan, matchRubriques, selectRubriques } from "./select";
import { computeWarnings, isBlocked } from "./warnings";
import type { EditionMemory, NightInput, NightJournalFacts, Rubrique } from "./types";

export * from "./types";
export { computeNightFacts, rankByTotal } from "./facts";
export { selectRubriques, matchRubriques, isBigNight, buildBilan, memoryOf, nearMiss } from "./select";
export { computeWarnings, isBlocked } from "./warnings";
export { personalTemplate, rubriqueTemplate, leagueTemplate } from "./templates";
export * from "./content";
export { composeContent, templateEdition, templateLeagueArticle, templatePersonalEditorial, personalEdition, allPronos, editionLabel, tokenizeLabels } from "./compose";

/** Paquet de faits complet d'une nuit (pur, sans base). */
export function buildNightJournalFacts(input: NightInput, memory: EditionMemory[] = []): NightJournalFacts {
  const facts = computeNightFacts(input);
  const avertissements = computeWarnings(input, facts);
  const selection = selectRubriques(facts, memory);
  // Le combo ouvre l'article, les récits de match le ferment.
  const estCombo = (r: Rubrique) => r.categorie === "le_combo";
  const rubriques = [...selection.filter(estCombo), ...selection.filter((r) => !estCombo(r)), ...matchRubriques(facts, selection)];
  return { ...facts, rubriques, bilan: buildBilan(facts), avertissements, bloque: isBlocked(avertissements) };
}
