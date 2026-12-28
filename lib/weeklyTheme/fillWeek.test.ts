import { expect, it } from "vitest";
import { fillWeek } from "./fillWeek";

const day = "2027-01-04";
const drafted = { weekEndDate: day, name: "Janvier S1", question: "", teams: ["SAS", "LAL"], publish: false, drawMode: null };

it("reprend une semaine du brouillon non créée au lancement", () => {
  expect(fillWeek(day, undefined, drafted)).toEqual({
    weekEndDate: day, name: "Janvier S1", question: "", teams: ["SAS", "LAL"], status: "TO_COMPLETE",
  });
});

it("garde la semaine créée plutôt que le brouillon", () => {
  const row = { week_end_date: day, name: "Créée", question: "Qui ?", team_abbreviations: ["BOS"], status: "PUBLISHED" as const };
  expect(fillWeek(day, row, drafted)).toMatchObject({ name: "Créée", teams: ["BOS"], status: "PUBLISHED" });
});

it("reste vide sans saisie", () => {
  expect(fillWeek(day).status).toBe("NONE");
  expect(fillWeek(day, undefined, { ...drafted, name: "", teams: [] }).status).toBe("NONE");
});
