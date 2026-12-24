import { describe, expect, it } from "vitest";
import { isPopupActive, parseAdminPopupForm, type AdminPopupForm } from "./index";

const ORIGIN = "https://panierballon.fr";
const NOW = Date.parse("2026-12-24T12:00:00Z");
const form: AdminPopupForm = { title: " Joyeux Noël ", body: "Ligne 1\nLigne 2", url: "", endsLocal: "2026-12-26T20:00" };

describe("parseAdminPopupForm", () => {
  it("nettoie, garde les retours à la ligne et lit la date à l'heure de Paris", () => {
    expect(parseAdminPopupForm(form, ORIGIN, NOW)).toEqual({
      popup: { title: "Joyeux Noël", body: "Ligne 1\nLigne 2", url: null, endsAt: "2026-12-26T19:00:00.000Z" },
    });
  });

  it("ramène une URL du site à son chemin, refuse un lien externe", () => {
    expect(parseAdminPopupForm({ ...form, url: `${ORIGIN}/play` }, ORIGIN, NOW)).toMatchObject({ popup: { url: "/play" } });
    expect(parseAdminPopupForm({ ...form, url: "https://exemple.com" }, ORIGIN, NOW)).toHaveProperty("error");
    expect(parseAdminPopupForm({ ...form, url: "//exemple.com" }, ORIGIN, NOW)).toHaveProperty("error");
  });

  it("refuse une date passée, absente ou impossible", () => {
    for (const endsLocal of ["2026-12-24T12:00", "", "2026-13-45T99:99"]) {
      expect(parseAdminPopupForm({ ...form, endsLocal }, ORIGIN, NOW)).toHaveProperty("error");
    }
  });

  it("refuse un titre ou un texte vide ou trop long", () => {
    for (const patch of [{ title: "  " }, { title: "a".repeat(61) }, { body: "" }, { body: "a".repeat(501) }]) {
      expect(parseAdminPopupForm({ ...form, ...patch }, ORIGIN, NOW)).toHaveProperty("error");
    }
  });
});

describe("isPopupActive", () => {
  const row = { ends_at: "2026-12-24T13:00:00Z", retracted_at: null };

  it("jusqu'à la date de fin, sauf retrait", () => {
    expect(isPopupActive(row, NOW)).toBe(true);
    expect(isPopupActive(row, Date.parse(row.ends_at))).toBe(false);
    expect(isPopupActive({ ...row, retracted_at: "2026-12-24T11:00:00Z" }, NOW)).toBe(false);
  });
});
