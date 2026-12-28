// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WeekBanner } from "./WeekBanner";

afterEach(cleanup);

describe("WeekBanner", () => {
  it("écrit les dates, les équipes, le nom et la question", () => {
    const { container } = render(
      <WeekBanner
        theme={{
          weekEndDate: "2027-01-04",
          name: "Semaine du Nouvel An",
          question: "Qui sera le premier champion de 2027 ?",
          teams: [
            { abbreviation: "SAS", nickname: "Spurs" },
            { abbreviation: "GSW", nickname: "Warriors" },
          ],
        }}
      />,
    );
    expect(screen.getByText("28 déc. – 3 janv. · Spurs · Warriors")).toBeTruthy();
    expect(screen.getByText("Semaine du Nouvel An")).toBeTruthy();
    expect(screen.getByText("Qui sera le premier champion de 2027 ?")).toBeTruthy();
    expect(container.querySelectorAll("img")).toHaveLength(2);
  });

  it("passe les logos sombres en blanc", () => {
    const { container } = render(
      <WeekBanner
        theme={{
          weekEndDate: "2027-01-04",
          name: "N",
          question: "Q",
          teams: [
            { abbreviation: "SAS", nickname: "Spurs" },
            { abbreviation: "PHX", nickname: "Suns" },
            { abbreviation: "GSW", nickname: "Warriors" },
          ],
        }}
      />,
    );
    const classes = [...container.querySelectorAll("img")].map((img) => img.className);
    expect(classes[0]).toContain("silhouette");
    expect(classes[1]).toContain("negative");
    expect(classes[2]).not.toMatch(/silhouette|negative/);
  });
});
