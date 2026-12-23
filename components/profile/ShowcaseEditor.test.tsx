// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setShowcaseBadgeAction } from "@/lib/actions/profile";
import type { BadgeDisplay } from "@/lib/queries/badges";
import { ShowcaseEditor } from "./ShowcaseEditor";

// Non-régression : le choix met environ 2,5 s, un second appui au même endroit
// remplaçait le badge choisi par un autre.

vi.mock("@/lib/actions/profile", () => ({
  setShowcaseBadgeAction: vi.fn(),
  removeShowcaseBadgeAction: vi.fn(),
}));
vi.mock("@/components/badges/BadgeEmblem", () => ({ BadgeEmblem: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const badge = (id: string, label: string) => ({ id, label, description: "" }) as unknown as BadgeDisplay;

describe("ShowcaseEditor", () => {
  it("n'envoie qu'un choix, puis ferme et confirme", async () => {
    let finish: (value: { success: true }) => void = () => {};
    vi.mocked(setShowcaseBadgeAction).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<ShowcaseEditor pinned={[]} unlocked={[badge("a", "Buzzer-beater"), badge("b", "Victorieux")]} />);

    fireEvent.click(screen.getByRole("button", { name: "Emplacement libre 1, choisir un badge" }));
    fireEvent.click(screen.getByRole("button", { name: "Buzzer-beater" }));
    fireEvent.click(screen.getByRole("button", { name: "Victorieux" }));

    expect(screen.getByText("Enregistrement…")).toBeTruthy();
    expect(setShowcaseBadgeAction).toHaveBeenCalledTimes(1);
    expect(setShowcaseBadgeAction).toHaveBeenCalledWith("a", 0);

    finish({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Badge ajouté à ta vitrine")).toBeTruthy();
  });

  it("garde la fenêtre ouverte et dit l'erreur", async () => {
    vi.mocked(setShowcaseBadgeAction).mockResolvedValue({ success: false, error: "Ça a raté." });
    render(<ShowcaseEditor pinned={[]} unlocked={[badge("a", "Buzzer-beater")]} />);

    fireEvent.click(screen.getByRole("button", { name: "Emplacement libre 1, choisir un badge" }));
    fireEvent.click(screen.getByRole("button", { name: "Buzzer-beater" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Ça a raté.");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
