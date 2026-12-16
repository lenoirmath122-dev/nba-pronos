// Réglages des notifications admin (chantier NOTIFS_ADMIN). Module pur.

/** Rattrapage e-mail des push sans accusé de réception. LIVRÉ DÉSACTIVÉ : à
 *  activer quand au moins FALLBACK_ADOPTION_TARGET % des appareils actifs ont
 *  le service worker SW_VERSION (affiché dans l'historique admin). Sinon les
 *  appareils restés sur l'ancien service worker, qui n'accusent jamais
 *  réception, recevraient tous l'e-mail en double. */
export const ADMIN_PUSH_EMAIL_FALLBACK: boolean = false;
export const FALLBACK_ADOPTION_TARGET = 80;
/** Délai sans accusé avant l'e-mail de rattrapage. */
export const FALLBACK_AFTER_MS = 15 * 60 * 1000;
/** Au-delà, on ne rattrape plus (évite un envoi tardif à l'activation). */
export const FALLBACK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Doit rester égal à `SW_VERSION` de public/sw.js (vérifié par un test). */
export const SW_VERSION = "2";

/** Abonnement « frais » : appareil vu depuis 30 jours ou moins. */
export const FRESH_DAYS = 30;

export const TITLE_MAX = 60;
export const BODY_MAX = 180;
export const EMAIL_BODY_MAX = 4000;
/** « Sans prono ce soir » : matchs dont le coup d'envoi tombe dans ce délai. */
export const TONIGHT_WINDOW_HOURS = 18;
export const SCHEDULE_MAX_DAYS = 60;
