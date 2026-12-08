import { describe, expect, it } from "vitest";
import { composeNewMatchesMessage, filterNotYetNotified, type AnnouncedMatch } from "./newMatchesMessage";

const m = (id: string, round: string | null = "CUP_SEMIS"): AnnouncedMatch => ({
  id,
  home: "NYK",
  away: "BOS",
  round,
  scheduledAt: "2026-12-08T01:00:00Z",
});

describe("composeNewMatchesMessage", () => {
  it("1 match : équipes + libellé du tour", () => {
    const msg = composeNewMatchesMessage([m("a")]);
    expect(msg.body).toBe("NYK - BOS (Demi-finales)");
    expect(msg.url).toBe("/play");
  });
  it("1 match sans tour connu : pas de parenthèses", () => {
    expect(composeNewMatchesMessage([m("a", null)]).body).toBe("NYK - BOS");
    expect(composeNewMatchesMessage([m("a", "INCONNU")]).body).toBe("NYK - BOS");
  });
  it("plusieurs matchs : titre avec le nombre, corps listant les matchs datés", () => {
    const msg = composeNewMatchesMessage([m("a"), { ...m("b"), home: "LAL", away: "GSW", scheduledAt: "2026-12-09T03:30:00Z" }]);
    expect(msg.title).toBe("2 nouveaux matchs à pronostiquer");
    expect(msg.body).toBe("NYK - BOS · 08/12 02:00\nLAL - GSW · 09/12 04:30");
    expect(msg.url).toBe("/play");
  });
});

describe("filterNotYetNotified", () => {
  it("retire les matchs déjà annoncés", () => {
    expect(filterNotYetNotified([m("a"), m("b")], new Set(["a"])).map((x) => x.id)).toEqual(["b"]);
  });
  it("tout déjà annoncé : liste vide", () => {
    expect(filterNotYetNotified([m("a")], new Set(["a"]))).toEqual([]);
  });
});
