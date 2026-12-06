import { describe, it, expect } from "vitest";
import { sortRoundsByTree, type TreeOrderRow } from "./treeOrder";

function s(id: string, slot_index: number, next_series_id: string | null, next_series_slot: 1 | 2 | null): TreeOrderRow {
  return { id, slot_index, next_series_id, next_series_slot };
}

describe("sortRoundsByTree", () => {
  it("range les quarts sous la demie qu'ils alimentent, slot 1 puis slot 2", () => {
    // Liens inversés par rapport à slot_index : seul l'arbre doit compter.
    const quarters = [s("q0", 0, "sf1", 2), s("q1", 1, "sf0", 1), s("q2", 2, "sf1", 1), s("q3", 3, "sf0", 2)];
    const semis = [s("sf1", 0, "f", 2), s("sf0", 1, "f", 1)];
    const final = [s("f", 0, null, null)];

    const [q, sf, f] = sortRoundsByTree([quarters, semis, final]);

    expect(f.map((x) => x.id)).toEqual(["f"]);
    expect(sf.map((x) => x.id)).toEqual(["sf0", "sf1"]);
    expect(q.map((x) => x.id)).toEqual(["q1", "q3", "q2", "q0"]);
  });

  it("reprend l'ordre slot_index quand les liens le suivent déjà (NBA Cup 2026)", () => {
    const quarters = [s("q2", 2, "sf1", 1), s("q0", 0, "sf0", 1), s("q3", 3, "sf1", 2), s("q1", 1, "sf0", 2)];
    const semis = [s("sf1", 1, "f", 2), s("sf0", 0, "f", 1)];
    const [q, sf] = sortRoundsByTree([quarters, semis, [s("f", 0, null, null)]]);

    expect(sf.map((x) => x.id)).toEqual(["sf0", "sf1"]);
    expect(q.map((x) => x.id)).toEqual(["q0", "q1", "q2", "q3"]);
  });

  it("départage par slot_index une série sans lien", () => {
    const [round] = sortRoundsByTree([[s("b", 1, null, null), s("a", 0, null, null)]]);
    expect(round.map((x) => x.id)).toEqual(["a", "b"]);
  });
});
