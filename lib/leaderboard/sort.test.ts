import { describe, expect, it } from "vitest";
import { sortByValueThenRank } from "./sort";

// Trois joueurs à égalité de valeur, reçus dans le désordre.
const rows = [
  { id: "c", rank: 7, points: 61 },
  { id: "top", rank: 1, points: 90 },
  { id: "b", rank: 6, points: 61 },
  { id: "last", rank: 8, points: 10 },
  { id: "a", rank: 5, points: 61 },
];

const ranks = (direction: "asc" | "desc") => sortByValueThenRank(rows, (row) => row.points, direction).map((row) => row.rank);

describe("sortByValueThenRank", () => {
  it("égalité à trois, tri décroissant : rangs croissants", () => {
    expect(ranks("desc")).toEqual([1, 5, 6, 7, 8]);
  });

  it("égalité à trois, tri croissant : la valeur s'inverse, pas le départage", () => {
    expect(ranks("asc")).toEqual([8, 5, 6, 7, 1]);
  });

  it("ne modifie pas le tableau reçu", () => {
    sortByValueThenRank(rows, (row) => row.points, "asc");
    expect(rows[0].id).toBe("c");
  });
});
