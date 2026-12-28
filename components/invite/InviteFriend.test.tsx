// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const createLeagueAction = vi.fn();
vi.mock("@/lib/actions/leagues", () => ({ createLeagueAction: (name: string) => createLeagueAction(name) }));

const { InviteFriend } = await import("./InviteFriend");

afterEach(() => {
  cleanup();
  createLeagueAction.mockReset();
});

const open = () => fireEvent.click(screen.getByRole("button", { name: /Inviter un ami/ }));
const create = (name: string) => {
  fireEvent.change(screen.getByLabelText("Nom de la ligue"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Créer" }));
};

describe("InviteFriend", () => {
  it("sans ligue : l'adresse de l'appli est prête, sans code ni obligation de créer", () => {
    render(<InviteFriend leagues={[]} />);
    open();
    expect(screen.getByRole("button", { name: "Sans ligue" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(window.location.host)).toBeTruthy();
    expect(screen.queryByText(/rejoindre/)).toBeNull();
  });

  it("« Sans ligue » remplace le lien de ligue", () => {
    render(<InviteFriend leagues={[{ id: "1", name: "Les potes", code: "AAAA1111" }]} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Sans ligue" }));
    expect(screen.queryByText(/rejoindre/)).toBeNull();
  });

  it("sans ligue : on peut en créer une, son lien est alors prêt", async () => {
    createLeagueAction.mockResolvedValue({ ok: true, id: "9", name: "Ma ligue", code: "CCCC3333" });
    render(<InviteFriend leagues={[]} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "+ Créer une ligue" }));
    create("Ma ligue");
    expect(await screen.findByText(/\/rejoindre\/CCCC3333/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ma ligue" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("« + Créer une ligue » sélectionne la ligue créée", async () => {
    createLeagueAction.mockResolvedValue({ ok: true, id: "2", name: "Bureau", code: "BBBB2222" });
    render(<InviteFriend leagues={[{ id: "1", name: "Les potes", code: "AAAA1111" }]} />);
    open();
    expect(screen.getByText(/\/rejoindre\/AAAA1111/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Créer une ligue" }));
    create("Bureau");
    expect(await screen.findByText(/\/rejoindre\/BBBB2222/)).toBeTruthy();
  });

  it("erreur de création affichée", async () => {
    createLeagueAction.mockResolvedValue({ ok: false, error: "Nom de ligue obligatoire" });
    render(<InviteFriend leagues={[]} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "+ Créer une ligue" }));
    create("x");
    expect((await screen.findByRole("alert")).textContent).toBe("Nom de ligue obligatoire");
  });
});
