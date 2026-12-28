// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PlayAssociatedBet } from "@/lib/queries/play";
import { MatchBetZone } from "./MatchBetZone";
import { ReopenBetButton } from "./ReopenBetButton";

// Bonus : « niveau en calcul » tant qu'il n'est pas modifiable, et une fenêtre
// de modification qui parle du bonus, pas du prono.

vi.mock("@/lib/actions/bets", () => ({ reopenBet: vi.fn(), submitBet: vi.fn() }));
vi.mock("@/lib/hooks/useUnsavedGuard", () => ({
  useUnsavedGuard: () => ({ markDirty: () => {}, clearDirty: () => {} }),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => () => {} }));
vi.mock("@/components/ui/ValidatedDialog", () => ({ useValidatedDialog: () => () => {} }));
vi.mock("@/components/auth/AuthGateProvider", () => ({
  useIsAuthenticated: () => true,
  useRequireAuth: () => () => {},
}));

afterEach(cleanup);

const zone = (canReopen: boolean) => (
  <MatchBetZone
    matchId="m1"
    seriesId="s1"
    bet={
      {
        betId: "b1",
        description: "Un joueur marque 30 points",
        status: "VALIDATED",
        canReopen,
        othersBetsHidden: true,
        isDifficultyValidated: canReopen,
        difficulty: "MEDIUM",
        category: "OTHER",
      } as unknown as PlayAssociatedBet
    }
    closedMessage={null}
    placeholderTeam="CLE"
    maxPoints={50}
    onViewOthers={() => {}}
  />
);

describe("textes du bonus", () => {
  it("dit que le niveau est en calcul tant que la modification n'est pas ouverte", () => {
    render(zone(false));
    expect(screen.getByText(/Niveau en calcul : tu pourras modifier ton bonus, une seule fois/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Modifier mon bonus" })).toBeNull();
  });

  it("propose la modification une fois le niveau fixé", () => {
    render(zone(true));
    expect(screen.queryByText(/Niveau en calcul : tu pourras/)).toBeNull();
    expect(screen.getByRole("button", { name: "Modifier mon bonus" })).toBeTruthy();
  });

  it("la fenêtre de modification parle du bonus", () => {
    render(<ReopenBetButton betId="b1" onReopened={() => {}} onError={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Modifier mon bonus" }));
    expect(screen.getByText("Modifier ton bonus ?")).toBeTruthy();
    expect(screen.getByText(/Ton\s+vainqueur et ton écart ne changent pas/)).toBeTruthy();
  });
});
