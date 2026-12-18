import { computeNightFacts } from "./facts";
import { buildBilan, selectRubriques } from "./select";
import { computeWarnings, isBlocked } from "./warnings";
import type { EditionMemory, NightInput, NightJournalFacts } from "./types";

export * from "./types";
export { computeNightFacts, rankByTotal } from "./facts";
export { selectRubriques, buildBilan, memoryOf, nearMiss } from "./select";
export { computeWarnings, isBlocked } from "./warnings";
export { personalTemplate, rubriqueTemplate, leagueTemplate } from "./templates";
export * from "./content";
export { composeContent, templateEdition, templateLeagueArticle, templatePersonalEditorial, personalEdition, allPronos, editionLabel, tokenizeLabels } from "./compose";

/** Paquet de faits complet d'une nuit (pur, sans base). */
export function buildNightJournalFacts(input: NightInput, memory: EditionMemory[] = []): NightJournalFacts {
  const facts = computeNightFacts(input);
  const avertissements = computeWarnings(input, facts);
  return { ...facts, rubriques: selectRubriques(facts, memory), bilan: buildBilan(facts), avertissements, bloque: isBlocked(avertissements) };
}
