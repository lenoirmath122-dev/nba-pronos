/** Bloc système texte, ou rien si le texte est vide.
 *
 *  L'API Anthropic refuse un bloc texte vide (HTTP 400). Les
 *  buildDynamicSystemText() des structure*Bet() renvoient "" quand les
 *  équipes du match sont inconnues : sans ce garde-fou, l'appel échouait à
 *  chaque fois et le pari partait en AI_UNAVAILABLE (bug du 14/12/2026,
 *  matchs du 25/12 de la Christmas Cup, série sans équipes). */
export function nonEmptyTextBlock(text: string): { type: "text"; text: string }[] {
  return text.trim() ? [{ type: "text", text }] : [];
}
