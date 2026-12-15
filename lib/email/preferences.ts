import { z } from "zod";

// Préférences e-mail : une catégorie = une colonne de `users`. Module pur, partagé
// par l'action serveur (validation) et les tests.

export const EMAIL_CATEGORIES = ["results", "reminders", "chat", "news"] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export const emailPreferenceInput = z.object({
  category: z.enum(EMAIL_CATEGORIES),
  enabled: z.boolean(),
});

const COLUMN: Record<EmailCategory, string> = {
  results: "email_results_enabled",
  reminders: "email_reminders_enabled",
  chat: "email_chat_enabled",
  news: "email_news_enabled",
};

/** Colonnes à écrire. L'activation « news » est un geste volontaire : elle garde sa preuve (date + source). */
export function emailPreferenceUpdate(
  category: EmailCategory,
  enabled: boolean,
  nowIso: string = new Date().toISOString()
): Record<string, boolean | string> {
  const update: Record<string, boolean | string> = { [COLUMN[category]]: enabled };
  if (category === "news" && enabled) {
    update.email_news_opt_in_at = nowIso;
    update.email_news_opt_in_source = "profile";
  }
  return update;
}

/** Micro-texte exact affiché sous les boutons d'inscription (e-mails de jeu activés d'office). */
export const SIGNUP_EMAIL_NOTICE =
  "Tu recevras tes rappels de pronos et tes résultats par email. Désactivable à tout moment.";
