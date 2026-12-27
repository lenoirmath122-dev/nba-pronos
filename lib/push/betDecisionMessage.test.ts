import { describe, expect, it } from "vitest";
import { betDecisionMessage } from "./betDecisionMessage";

const base = {
  decision: "VALIDATED" as const,
  description: "Brunson marque 30 pts",
  points: 15,
  refusalReason: null,
  canReopen: true,
};

describe("betDecisionMessage", () => {
  it("donne la valeur et rappelle la modification unique", () => {
    expect(betDecisionMessage(base)).toEqual({
      title: "Ton prono perso vaut 15 pts",
      body: "« Brunson marque 30 pts » Modifiable une fois jusqu'au coup d'envoi.",
    });
  });

  it("ne promet pas une modification déjà utilisée ou trop tardive", () => {
    expect(betDecisionMessage({ ...base, canReopen: false }).body).toBe("« Brunson marque 30 pts »");
  });

  it("dit quand la valeur a changé", () => {
    expect(betDecisionMessage({ ...base, decision: "REVALUED", points: 1 }).title).toBe(
      "Ton prono perso vaut maintenant 1 pt"
    );
  });

  it("donne le motif d'un refus, sans parler de points", () => {
    expect(betDecisionMessage({ ...base, decision: "REJECTED", refusalReason: "Trop vague" })).toEqual({
      title: "Prono perso refusé",
      body: "« Brunson marque 30 pts » : Trop vague",
    });
  });

  it("raccourcit un énoncé trop long", () => {
    expect(betDecisionMessage({ ...base, description: "a".repeat(200), canReopen: false }).body.length).toBeLessThan(90);
  });
});
