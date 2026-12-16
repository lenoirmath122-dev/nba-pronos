import { describe, expect, it } from "vitest";
import { kickoffNoticeText, kickoffWhen } from "./home";

// Christmas Cup : 1er match le 17/12 à 19h00 à New York, soit 01h00 à Paris le 18.
const NIGHT_KICKOFF = "2026-12-18T00:00:00Z";
const cup = { name: "Christmas Cup", type: "DAILY_MATCH" as const };

describe("kickoffWhen", () => {
  it("parle de la nuit après minuit à Paris", () => {
    expect(kickoffWhen(NIGHT_KICKOFF)).toBe("dans la nuit du 17 au 18");
  });

  it("donne la date et l'heure de Paris le même jour", () => {
    expect(kickoffWhen("2026-12-25T17:00:00Z")).toBe("le 25/12 à 18:00");
  });
});

describe("kickoffNoticeText", () => {
  it("annonce le premier coup d'envoi", () => {
    expect(kickoffNoticeText(cup, NIGHT_KICKOFF, Date.parse("2026-12-16T12:00:00Z"))).toBe(
      "La Christmas Cup commence dans la nuit du 17 au 18"
    );
  });

  it("ne dit plus « commence » une fois le match lancé", () => {
    expect(kickoffNoticeText(cup, NIGHT_KICKOFF, Date.parse("2026-12-18T01:00:00Z"))).toBe(
      "La Christmas Cup a commencé : le classement arrive après le premier résultat."
    );
  });

  it("accorde au pluriel pour les Playoffs", () => {
    expect(
      kickoffNoticeText({ name: "Playoffs 2027", type: "PLAYOFFS" }, NIGHT_KICKOFF, Date.parse("2026-12-16T12:00:00Z"))
    ).toBe("Les Playoffs 2027 commencent dans la nuit du 17 au 18");
  });
});
