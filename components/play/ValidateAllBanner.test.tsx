// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ValidateAllBanner } from "./ValidateAllBanner";

// Le bandeau « Tout valider » : seulement à partir de 2 brouillons prêts, et la
// carte touchée reste à sa place quand il arrive ou part.

vi.mock("@/lib/actions/matches", () => ({ validateAllCompleteMatchPredictions: vi.fn() }));
vi.mock("@/components/ui/ValidatedDialog", () => ({ useValidatedDialog: () => () => {} }));

afterEach(cleanup);

const ready = (n: number) => Array.from({ length: n }, (_, i) => ({ matchId: `m${i}`, recap: `CLE de ${i + 1}` }));

describe("bandeau Tout valider", () => {
  it("n'apparaît qu'à partir de 2 brouillons prêts", () => {
    const { rerender } = render(<ValidateAllBanner readyMatches={ready(1)} />);
    expect(screen.queryByRole("button", { name: "Tout valider" })).toBeNull();
    rerender(<ValidateAllBanner readyMatches={ready(2)} />);
    expect(screen.getByRole("button", { name: "Tout valider" })).toBeTruthy();
  });

  it("compense le défilement quand il pousse la carte", () => {
    const card = document.body.appendChild(document.createElement("div"));
    card.id = "match-m0";
    card.getBoundingClientRect = () =>
      ({ top: document.querySelector("button") ? 180 : 100, bottom: 400 }) as DOMRect;
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    const { rerender } = render(<ValidateAllBanner readyMatches={ready(1)} />);
    rerender(<ValidateAllBanner readyMatches={ready(2)} />);
    expect(scrollBy).toHaveBeenLastCalledWith(0, 80);
    rerender(<ValidateAllBanner readyMatches={ready(1)} />);
    expect(scrollBy).toHaveBeenLastCalledWith(0, -80);
    card.remove();
    scrollBy.mockRestore();
  });
});
