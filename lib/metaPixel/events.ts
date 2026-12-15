// Meta Pixel : constantes partagées serveur/client.
//
// Le serveur ne parle jamais à Meta. Quand un événement de conversion a lieu
// (compte créé, premier prono), il pose le cookie court PIXEL_EVENTS_COOKIE ;
// le navigateur l'envoie à Meta seulement si le consentement est donné, puis
// l'efface. Un événement part donc au plus une fois, et jamais au clic ni au
// rechargement. Aucune donnée personnelle : le cookie ne contient que des noms
// d'événements.

export const META_PIXEL_ID = "3884565618359482";

export const PIXEL_EVENTS_COOKIE = "pb_px";
/** Assez pour revenir de la redirection qui suit l'action, pas plus. */
export const PIXEL_EVENTS_COOKIE_MAX_AGE = 600;

export const PIXEL_EVENTS = {
  /** Événement standard Meta. */
  CompleteRegistration: "standard",
  /** Événement personnalisé (fbq('trackCustom')). */
  FirstProno: "custom",
} as const;

export type PixelEvent = keyof typeof PIXEL_EVENTS;

export function parsePixelEvents(raw: string | undefined | null): PixelEvent[] {
  if (!raw) return [];
  const names = decodeURIComponent(raw).split(",");
  return [...new Set(names)].filter((n): n is PixelEvent => n in PIXEL_EVENTS);
}
