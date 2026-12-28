import { describe, expect, it } from "vitest";
import { TEAM_COLORS } from "@/lib/labels/teamColors";
import { contrastRatio, teamColorVars, themeColors } from "./colors";

describe("themeColors", () => {
  it("donne aux 30 équipes un fond lisible en blanc et une bordure visible sur fond sombre", () => {
    const abbreviations = Object.keys(TEAM_COLORS);
    expect(abbreviations).toHaveLength(30);
    for (const abbreviation of abbreviations) {
      const { solid, edge } = themeColors(abbreviation)!;
      expect(contrastRatio(solid, "#FFFFFF"), abbreviation).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(edge, "#161B26"), abbreviation).toBeGreaterThanOrEqual(3);
    }
  });

  it("garde la primaire quand elle suffit, et la teinte foncée des Spurs", () => {
    expect(themeColors("BOS")!.solid).toBe("#007A33");
    expect(themeColors("GSW")!.solid).toBe("#1D428A");
    expect(themeColors("SAS")!.solid).toBe("#4F585E");
  });

  it("ne colore pas une équipe inconnue", () => {
    expect(themeColors("E2H")).toBeNull();
    expect(teamColorVars("E2H")).toBeUndefined();
  });
});
