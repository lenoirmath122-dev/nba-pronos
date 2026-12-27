import { test as base, expect } from "@playwright/test";

/** `test` partagé par toutes les specs : désactive la popup « nouveau badge »
 *  (NewBadgesWatcher, p3-9) et la popup hebdo (WeeklyPopupWatcher, lot 5) avant
 *  le chargement de chaque page. La première s'ouvre
 *  ~800 ms après le montage de la coquille, à un instant non déterministe, dès
 *  qu'un badge gagné n'a pas été vu sur l'appareil -- or les specs en font
 *  gagner (pari perso, prono validé). Son fond interceptait alors les clics en
 *  plein scénario (CI rouge du 05/10/2026, T-UI-03 puis T-UI-02) ; un
 *  `addLocatorHandler` ne suffit pas, un clic qui part pile pendant son
 *  apparition est perdu sans que rien ne le signale. Aucune spec ne teste la
 *  popup elle-même. */
export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("badges-popup:disabled", "1");
        // Popup hebdo (lot 5) : même raison, son fond avale les clics.
        window.localStorage.setItem("weekly-popup:disabled", "1");
        // Récap « depuis ta dernière visite » : même raison.
        window.localStorage.setItem("activity-recap:disabled", "1");
        // Guide d'onboarding (notifications + raccourci écran d'accueil) :
        // visible seulement sur mobile, son fond avale les clics.
        window.localStorage.setItem("onboarding-guide:disabled", "1");
        // Popup « Remplis ton bracket NBA Cup » : même raison.
        window.localStorage.setItem("nba-cup-popup:disabled", "1");
        // Popup « Christmas Cup » : même raison.
        window.localStorage.setItem("xmas-cup-popup:disabled", "1");
        // Annonce libre de l'admin : même raison.
        window.localStorage.setItem("admin-popup:disabled", "1");
        // Visite guidée « projecteur » (components/tour) : son calque bloque
        // les clics hors de l'élément éclairé.
        window.localStorage.setItem("tour:disabled", "1");
        // Bandeau de consentement CNIL (lib/consent) : son fond intercepte les
        // clics. On pré-remplit un refus (le pixel Meta ne se charge pas en CI).
        window.localStorage.setItem("pb_consent", JSON.stringify({ v: "denied", at: Date.now() }));
      } catch {
        // about:blank et autres origines opaques : pas de stockage, rien à couper.
      }
    });
    await provide(page);
  },
});

export { expect };
