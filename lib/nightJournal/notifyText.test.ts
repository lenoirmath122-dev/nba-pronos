import { describe, expect, it } from "vitest";
import { JOURNAL_PUSH_TITLE, journalEmailSubject, journalHeadline, journalPath, journalPushText, journalSourceFromSearch } from "./notifyText";

describe("textes et lien du Journal dans les notifications", () => {
  it("lien profond : ouvre l'accueil avec la source", () => {
    expect(journalPath("push")).toBe("/home?journal=push");
    expect(journalPath("email")).toBe("/home?journal=email");
    expect(journalSourceFromSearch("?journal=push")).toBe("push");
    expect(journalSourceFromSearch("?utm_source=email&journal=email")).toBe("email");
    expect(journalSourceFromSearch("?journal=auto")).toBeNull();
    expect(journalSourceFromSearch("")).toBeNull();
  });

  it("titre : l'édition perso d'abord, sinon la ligue, coupé s'il est trop long", () => {
    expect(journalHeadline("Ta nuit de rêve", "La ligue en feu")).toBe("Ta nuit de rêve");
    expect(journalHeadline(null, "La ligue en feu")).toBe("La ligue en feu");
    expect(journalHeadline("  ", "La ligue en feu")).toBe("La ligue en feu");
    const long = journalHeadline(undefined, "x".repeat(300));
    expect(long.length).toBeLessThanOrEqual(90);
    expect(long.endsWith("…")).toBe(true);
  });

  it("push : le titre du Journal, puis le récap habituel s'il existe", () => {
    const withBase = journalPushText({ title: "Ton récap du matin", body: "Cette nuit : +13 pts, tu passes 2e (▲1)." }, "Ta nuit de rêve");
    expect(withBase.title).toBe(JOURNAL_PUSH_TITLE);
    expect(withBase.body).toBe("Ta nuit de rêve · Cette nuit : +13 pts, tu passes 2e (▲1).");
    expect(journalPushText(null, "La ligue en feu")).toEqual({ title: JOURNAL_PUSH_TITLE, body: "La ligue en feu" });
    expect(journalPushText({ title: "t", body: "y".repeat(400) }, "Titre").body.length).toBeLessThanOrEqual(180);
  });

  it("objet d'e-mail", () => {
    expect(journalEmailSubject("Ta nuit de rêve")).toBe("Le Journal de la nuit : Ta nuit de rêve");
  });
});
