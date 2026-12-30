// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WeekSeparator } from "./WeekSeparator";

const teams = [
  { abbreviation: "NOP", nickname: "Pelicans" },
  { abbreviation: "DAL", nickname: "Mavericks" },
];
const theme = { weekEndDate: "2027-01-11", name: "Janvier S2", question: "", teams };

afterEach(cleanup);

describe("WeekSeparator", () => {
  it("annonce les dates, les équipes et le nom de la semaine", () => {
    render(<WeekSeparator weekEndDate="2027-01-11" theme={theme} />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Janvier S2");
    expect(screen.getByText("4 – 10 janv. · Pelicans · Mavericks")).toBeTruthy();
  });

  it("ne répète pas les équipes quand elles servent de nom", () => {
    render(<WeekSeparator weekEndDate="2027-01-11" theme={{ ...theme, name: "Pelicans · Mavericks" }} />);
    expect(screen.getByText("4 – 10 janv.")).toBeTruthy();
  });

  it("se limite aux dates quand la semaine n'est pas publiée", () => {
    render(<WeekSeparator weekEndDate="2027-01-11" theme={null} />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Semaine du 4 au 10 janv.");
  });
});
