import { describe, expect, it } from "vitest";
import { nonEmptyTextBlock } from "./systemBlocks";

describe("nonEmptyTextBlock", () => {
  it("omet un texte vide ou blanc (l'API refuse un bloc texte vide)", () => {
    expect(nonEmptyTextBlock("")).toEqual([]);
    expect(nonEmptyTextBlock("  \n")).toEqual([]);
  });
  it("garde un texte non vide tel quel", () => {
    expect(nonEmptyTextBlock("\n\nteam1 = Knicks")).toEqual([{ type: "text", text: "\n\nteam1 = Knicks" }]);
  });
});
