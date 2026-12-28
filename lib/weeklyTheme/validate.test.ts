import { describe, expect, it } from "vitest";
import { checkThemeInput } from "./validate";

const NOW = Date.parse("2026-12-30T12:00:00Z"); // semaine close le 4 janvier
const ok = { weekEndDate: "2027-01-04", name: " Semaine ", question: " Qui ? ", teams: ["SAS", "GSW", ""] };
const error = (patch: Partial<typeof ok>) => checkThemeInput({ ...ok, ...patch }, NOW);

describe("checkThemeInput", () => {
  it("nettoie une saisie correcte", () => {
    expect(checkThemeInput(ok, NOW)).toEqual({
      value: { weekEndDate: "2027-01-04", name: "Semaine", question: "Qui ?", teams: ["SAS", "GSW"] },
    });
  });

  it("refuse une semaine passée ou qui ne finit pas un lundi", () => {
    expect(error({ weekEndDate: "2026-12-28" })).toHaveProperty("error");
    expect(error({ weekEndDate: "2027-01-05" })).toHaveProperty("error");
    expect(error({ weekEndDate: "n'importe quoi" })).toHaveProperty("error");
  });

  it("accepte une semaine réduite à ses équipes", () => {
    expect(checkThemeInput({ ...ok, name: " ", question: "" }, NOW)).toMatchObject({ value: { name: "", question: "" } });
  });

  it("refuse les textes trop longs, et les équipes incorrectes", () => {
    expect(error({ name: "x".repeat(41) })).toHaveProperty("error");
    expect(error({ question: "x".repeat(91) })).toHaveProperty("error");
    expect(error({ teams: [] })).toHaveProperty("error");
    expect(error({ teams: ["SAS", "SAS"] })).toHaveProperty("error");
    expect(error({ teams: ["SAS", "GSW", "BOS", "LAL"] })).toHaveProperty("error");
    expect(error({ teams: ["E2H"] })).toHaveProperty("error");
  });
});
