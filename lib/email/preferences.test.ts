import { describe, expect, it } from "vitest";
import { emailPreferenceInput, emailPreferenceUpdate, SIGNUP_EMAIL_NOTICE } from "./preferences";

describe("préférences e-mail", () => {
  it("refuse une catégorie inconnue ou un booléen invalide", () => {
    expect(emailPreferenceInput.safeParse({ category: "admin", enabled: true }).success).toBe(false);
    expect(emailPreferenceInput.safeParse({ category: "chat", enabled: "oui" }).success).toBe(false);
    expect(emailPreferenceInput.safeParse({ category: "chat", enabled: false }).success).toBe(true);
  });

  it("n'écrit que la colonne de la catégorie", () => {
    expect(emailPreferenceUpdate("results", false)).toEqual({ email_results_enabled: false });
    expect(emailPreferenceUpdate("reminders", true)).toEqual({ email_reminders_enabled: true });
    expect(emailPreferenceUpdate("chat", false)).toEqual({ email_chat_enabled: false });
  });

  it("activer les news garde la preuve d'opt-in ; les désactiver ne l'écrit pas", () => {
    expect(emailPreferenceUpdate("news", true, "2026-12-15T10:00:00.000Z")).toEqual({
      email_news_enabled: true,
      email_news_opt_in_at: "2026-12-15T10:00:00.000Z",
      email_news_opt_in_source: "profile",
    });
    expect(emailPreferenceUpdate("news", false)).toEqual({ email_news_enabled: false });
  });

  it("micro-texte d'inscription exact", () => {
    expect(SIGNUP_EMAIL_NOTICE).toBe(
      "Tu recevras tes rappels de pronos et tes résultats par email. Désactivable à tout moment."
    );
  });
});
