// Consentement aux traceurs non essentiels (aujourd'hui : Meta Pixel).
// Gardé dans le navigateur seulement (localStorage), 6 mois, puis redemandé
// (recommandation CNIL). Aucun traceur n'est chargé tant qu'il n'y a pas
// « granted ».

export type ConsentChoice = "granted" | "denied";

const KEY = "pb_consent";
const MAX_AGE_MS = 182 * 24 * 3600 * 1000;
/** Émis sur window à chaque choix. */
export const CONSENT_CHANGE_EVENT = "pb-consent-change";
/** Émis par le lien « Gérer les cookies » pour rouvrir le bandeau. */
export const CONSENT_OPEN_EVENT = "pb-consent-open";

export function readConsent(): ConsentChoice | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v?: unknown; at?: unknown };
    if (parsed.v !== "granted" && parsed.v !== "denied") return null;
    if (typeof parsed.at !== "number" || Date.now() - parsed.at > MAX_AGE_MS) return null;
    return parsed.v;
  } catch {
    return null;
  }
}

export function writeConsent(choice: ConsentChoice): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ v: choice, at: Date.now() }));
  } catch {
    // Stockage indisponible : le choix vaut pour la page en cours.
  }
  window.dispatchEvent(new CustomEvent<ConsentChoice>(CONSENT_CHANGE_EVENT, { detail: choice }));
}

export function openConsentSettings(): void {
  window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}

/** Pour useSyncExternalStore : suit les choix faits dans la page. */
export function subscribeConsent(onChange: () => void): () => void {
  window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
}

/** Côté serveur : aucun choix connu, donc rien n'est chargé. */
export function serverConsent(): ConsentChoice | null {
  return null;
}
