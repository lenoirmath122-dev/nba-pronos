// Journal de la nuit — texte et lien des notifications (push et e-mail), Lot 4.
// Module PUR : aucune lecture de base, aucun accès à l'environnement.

export const JOURNAL_PUSH_TITLE = "Le Journal de la nuit";
const HEADLINE_MAX = 90;
const BODY_MAX = 180;

export type JournalSource = "push" | "email";

/** Lien profond : ouvre l'appli, la popup du Journal s'affiche et la vue est marquée avec cette source. */
export function journalPath(source: JournalSource): string {
  return `/home?journal=${source}`;
}

/** Lecture du paramètre `journal` d'une URL (null si absent ou inconnu). */
export function journalSourceFromSearch(search: string): JournalSource | null {
  const value = new URLSearchParams(search).get("journal");
  return value === "push" || value === "email" ? value : null;
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Titre à annoncer : l'édition personnelle du joueur si elle existe, sinon l'article de la ligue. */
export function journalHeadline(personal: string | null | undefined, league: string): string {
  const own = personal?.trim();
  return clip(own ? own : league, HEADLINE_MAX);
}

/**
 * Push du récap quand une édition PUBLISHED existe : le titre du Journal en tête,
 * puis le texte du récap habituel (points, rang, match à pronostiquer) s'il y en a.
 * Sans récap habituel (joueur qui n'a rien à pronostiquer), le titre seul part.
 */
export function journalPushText(base: { title: string; body: string } | null, headline: string): { title: string; body: string } {
  const body = base ? `${headline} · ${base.body}` : headline;
  return { title: JOURNAL_PUSH_TITLE, body: clip(body, BODY_MAX) };
}

/** Objet de l'e-mail « résultat du matin » quand le Journal est publié. */
export function journalEmailSubject(headline: string): string {
  return clip(`${JOURNAL_PUSH_TITLE} : ${headline}`, 110);
}
