import { describe, expect, it, vi } from "vitest";
import { copyInvite, inviteUrl, mergeLeagues, NO_LEAGUE, selectedLeague, shareInvite } from "./invite";

const A = { id: "1", name: "Les potes", code: "AAAA1111" };
const B = { id: "2", name: "Bureau", code: "BBBB2222" };

describe("choix et création de ligue", () => {
  it("sans ligue : aucune sélection, l'adresse de l'appli sans code", () => {
    expect(selectedLeague([], null)).toBeNull();
    expect(selectedLeague([A, B], NO_LEAGUE)).toBeNull();
    expect(inviteUrl("https://panierballon.fr", null)).toBe("https://panierballon.fr");
  });

  it("avec des ligues : choix, la première par défaut", () => {
    expect(selectedLeague([A, B], null)).toBe(A);
    expect(selectedLeague([A, B], "2")).toBe(B);
    expect(selectedLeague([A, B], "inconnue")).toBe(A);
  });

  it("la ligue créée est ajoutée et sélectionnable, sans doublon après rafraîchissement", () => {
    expect(selectedLeague(mergeLeagues([A], [B]), "2")).toBe(B);
    expect(mergeLeagues([A, B], [B])).toEqual([A, B]);
  });

  it("lien /rejoindre/<code>", () => {
    expect(inviteUrl("https://panierballon.fr", "AAAA1111")).toBe("https://panierballon.fr/rejoindre/AAAA1111");
  });
});

describe("partager et copier", () => {
  const url = "https://x/rejoindre/AAAA1111";

  it("partage natif quand il existe", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    expect(await shareInvite({ share }, url, "Les potes")).toBe("shared");
    expect(share.mock.calls[0][0]).toMatchObject({ url });
  });

  it("le texte ne parle de ligue qu'avec une ligue", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    await shareInvite({ share }, "https://x", null);
    await shareInvite({ share }, url, "Les potes");
    expect(share.mock.calls[0][0].text).not.toMatch(/ligue/);
    expect(share.mock.calls[1][0].text).toContain("Les potes");
  });

  it("sans partage natif : copie", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await shareInvite({ clipboard: { writeText } }, url, "L")).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it("feuille de partage fermée : rien n'est copié", async () => {
    const writeText = vi.fn();
    const share = vi.fn().mockRejectedValue(Object.assign(new Error("x"), { name: "AbortError" }));
    expect(await shareInvite({ share, clipboard: { writeText } }, url, "L")).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("partage en échec : copie ; presse-papiers absent : failed", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockRejectedValue(new Error("NotAllowed"));
    expect(await shareInvite({ share, clipboard: { writeText } }, url, "L")).toBe("copied");
    expect(await copyInvite({}, url)).toBe("failed");
  });
});
