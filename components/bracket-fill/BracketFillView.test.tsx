// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BracketFillData } from "@/lib/queries/bracket-fill";
import { BracketFillView } from "./BracketFillView";

const requireAuth = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/auth/AuthGateProvider", () => ({ useRequireAuth: () => requireAuth }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => vi.fn() }));
vi.mock("@/lib/actions/bracket-fill", () => ({
  saveBracketPick: vi.fn(),
  validateBracket: vi.fn(),
  resetBracket: vi.fn(),
}));

// jsdom ne fait pas défiler : le poster vise la série à remplir au chargement.
Element.prototype.scrollIntoView = vi.fn();
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const team = (id: string) => ({ teamId: id, abbreviation: id, name: `Équipe ${id}` });

const DATA: BracketFillData = {
  competitionId: "po",
  competitionType: "PLAYOFFS",
  isStructureKnown: true,
  deadline: "2999-01-01T00:00:00Z",
  isDeadlinePassed: false,
  isValidated: false,
  isAutoValidated: false,
  filledCount: 0,
  totalCount: 1,
  isGuest: true,
  guest: {
    series: [{ id: "q1", round: "ROUND_1", next_series_id: null, next_series_slot: null, team1_id: "BOS", team2_id: "MIA" }],
    teams: { BOS: { abbreviation: "BOS", name: "Équipe BOS" }, MIA: { abbreviation: "MIA", name: "Équipe MIA" } },
  },
  rounds: [
    {
      key: "ROUND_1",
      label: "1er tour",
      series: [
        {
          seriesId: "q1",
          round: "ROUND_1",
          conference: "EAST",
          teamA: team("BOS"),
          teamB: team("MIA"),
          isSelectable: true,
          myPick: { winnerTeamId: null, scoreFormat: null },
          hasBet: false,
          myBet: null,
          realTeamA: team("BOS"),
          realTeamB: team("MIA"),
          nextSeriesId: null,
        },
      ],
    },
  ],
};

describe("bracket des playoffs en invité", () => {
  it("vainqueur et score gardés dans le navigateur, compte demandé à la validation", () => {
    render(<BracketFillView data={DATA} reprise={false} />);
    expect(screen.queryByText("Proposer un prono")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Équipe BOS/ }));
    expect(screen.getByText("0/1 séries")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Score de la série pour Équipe BOS"), { target: { value: "4-2" } });
    expect(screen.getByText("1/1 séries")).toBeTruthy();
    const draft = JSON.parse(window.localStorage.getItem("pb.bracketDraft.v1:po") ?? "{}");
    expect(draft.picks).toEqual({ q1: "BOS" });
    expect(draft.scores).toEqual({ q1: "4-2" });

    fireEvent.click(screen.getByRole("button", { name: "Valider mon bracket" }));
    expect(requireAuth).toHaveBeenCalledWith({
      type: "bracket",
      returnUrl: "/play/bracket",
      payload: { closesAt: Date.parse("2999-01-01T00:00:00Z") },
    });
  });
});
