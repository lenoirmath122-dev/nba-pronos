// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MatchDay, UpcomingMatchRow } from "@/lib/queries/play";
import { MatchDayGroup } from "./MatchDayGroup";

vi.mock("./UpcomingRow", () => ({
  UpcomingRow: ({ match }: { match: UpcomingMatchRow }) => <div id={`match-${match.matchId}`}>{match.matchId}</div>,
}));

window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;

const match = (matchId: string, viewStatus: UpcomingMatchRow["viewStatus"]) =>
  ({
    matchId,
    viewStatus,
    homeTeam: { name: `Domicile ${matchId}`, abbreviation: "PHI" },
    awayTeam: { name: `Extérieur ${matchId}`, abbreviation: "CLE" },
  }) as UpcomingMatchRow;

const night = (...matches: UpcomingMatchRow[]): MatchDay => ({
  key: "2026-12-26",
  label: "Nuit du sam. 26 au dim. 27",
  hint: "Ce soir",
  matches,
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("MatchDayGroup", () => {
  it("compte les pronos prêts et donne une pastille par match", () => {
    render(<MatchDayGroup day={night(match("a", "VALIDATED"), match("b", "READY"), match("c", "TODO"))} maxBetPoints={25} />);
    expect(screen.getByRole("heading", { name: "Nuit du sam. 26 au dim. 27" })).toBeTruthy();
    // Dans le titre et dans le rappel collé en haut.
    expect(screen.getAllByText("2/3 prêts")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Domicile a contre Extérieur a, validé" }).textContent).toBe("PHI-CLE✓");
    expect(screen.getByRole("link", { name: "Domicile c contre Extérieur c, à faire" }).textContent).toBe("PHI-CLE");
  });

  it("un seul match : ni pastille ni flèche", () => {
    render(<MatchDayGroup day={night(match("a", "TODO"))} maxBetPoints={25} />);
    expect(screen.getAllByText("À faire")).toHaveLength(2);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("la ligne collée en haut nomme la carte à l'écran, et suit le glissement", () => {
    const b = { ...match("b", "READY"), homeTeam: { name: "Boston", abbreviation: "BOS" } } as UpcomingMatchRow;
    const { container } = render(<MatchDayGroup day={night(match("a", "TODO"), b)} maxBetPoints={25} />);
    const reminder = () => container.querySelector("section > div")!.textContent;
    expect(reminder()).toBe("Nuit du 26 au 27PHI-CLE1/2 prêts");

    const box = (left: number) => () => ({ left, right: left + 300, width: 300 }) as DOMRect;
    const scroller = container.querySelector<HTMLElement>("[data-match-scroller]")!;
    scroller.getBoundingClientRect = box(0);
    document.getElementById("match-a")!.getBoundingClientRect = box(-300);
    document.getElementById("match-b")!.getBoundingClientRect = box(0);
    fireEvent.scroll(scroller);
    expect(reminder()).toBe("Nuit du 26 au 27BOS-CLE✓1/2 prêts");
  });

  it("une pastille amène sa carte au début de la ligne", () => {
    const { container } = render(<MatchDayGroup day={night(match("a", "TODO"), match("b", "TODO"))} maxBetPoints={25} />);
    const scroller = container.querySelector<HTMLElement>("[data-match-scroller]")!;
    scroller.scrollBy = vi.fn() as never;
    document.getElementById("match-b")!.getBoundingClientRect = () => ({ left: 300 }) as DOMRect;
    fireEvent.click(screen.getByRole("link", { name: /Domicile b/ }));
    expect(scroller.scrollBy).toHaveBeenCalledWith({ left: 300, behavior: "smooth" });
  });

  it("un lien vers un match ouvre la section repliée et montre la carte", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    window.location.hash = "#match-a";
    const { container } = render(
      <details>
        <MatchDayGroup day={night(match("a", "TODO"))} maxBetPoints={25} />
      </details>
    );
    expect(container.querySelector("details")!.hasAttribute("open")).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });
});
