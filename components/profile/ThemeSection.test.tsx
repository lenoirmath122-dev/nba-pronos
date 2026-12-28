// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { updateThemePreference } from "@/lib/actions/profile";
import { ThemeSection } from "./ThemeSection";

// Non-régression : un appui fait pendant l'enregistrement du précédent (2 à
// 3 s) était ignoré sans rien dire.

vi.mock("@/lib/actions/profile", () => ({ updateThemePreference: vi.fn(), updateBackgroundTheme: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.documentElement.removeAttribute("data-theme");
});

const pressed = () => screen.getAllByRole("button", { pressed: true })[0].textContent;

describe("ThemeSection", () => {
  it("prend en compte un second choix pendant l'enregistrement du premier", async () => {
    let finish: (value: { success: true }) => void = () => {};
    vi.mocked(updateThemePreference)
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce({ success: true });
    render(<ThemeSection theme="PHOTO" backgroundTheme="MURAL" />);

    fireEvent.click(screen.getByRole("button", { name: "Sombre" }));
    fireEvent.click(screen.getByRole("button", { name: "Clair" }));
    expect(pressed()).toBe("Clair");
    expect(updateThemePreference).toHaveBeenCalledTimes(1);

    finish({ success: true });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Enregistré"));
    expect(vi.mocked(updateThemePreference).mock.calls).toEqual([["DARK"], ["LIGHT"]]);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("revient au dernier choix enregistré si l'un échoue", async () => {
    vi.mocked(updateThemePreference)
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, error: "Ça a raté." });
    render(<ThemeSection theme="PHOTO" backgroundTheme="MURAL" />);

    fireEvent.click(screen.getByRole("button", { name: "Sombre" }));
    fireEvent.click(screen.getByRole("button", { name: "Clair" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Ça a raté.");
    expect(pressed()).toBe("Sombre");
  });
});
