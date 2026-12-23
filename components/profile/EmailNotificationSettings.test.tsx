// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const update = vi.fn();
vi.mock("@/lib/actions/notifications", () => ({ updateEmailPreference: (...args: unknown[]) => update(...args) }));

import { EmailNotificationSettings } from "./EmailNotificationSettings";

const initial = { reminders: true, results: true, chat: true, news: false };

afterEach(() => {
  cleanup();
  update.mockReset();
});

describe("EmailNotificationSettings", () => {
  it("ne perd pas un appui sur une autre ligne pendant un enregistrement", async () => {
    const release: (() => void)[] = [];
    update.mockImplementation(() => new Promise((resolve) => release.push(() => resolve({ success: true }))));
    render(<EmailNotificationSettings initial={initial} pushActive={false} />);
    const [reminders, results] = screen.getAllByRole("switch");

    fireEvent.click(reminders);
    fireEvent.click(reminders);
    fireEvent.click(results);

    expect(update.mock.calls).toEqual([
      ["reminders", false],
      ["results", false],
    ]);
    expect(reminders.getAttribute("aria-disabled")).toBe("true");
    expect(reminders.hasAttribute("disabled")).toBe(false);

    await act(async () => release.forEach((done) => done()));
    expect(screen.getAllByText("Enregistré")).toHaveLength(2);
    expect(screen.getAllByText("Coupé")).toHaveLength(3);
  });

  it("revient à l'état précédent si l'enregistrement échoue", async () => {
    update.mockResolvedValue({ success: false, error: "Raté." });
    render(<EmailNotificationSettings initial={initial} pushActive />);
    const [reminders] = screen.getAllByRole("switch");

    await act(async () => fireEvent.click(reminders));

    expect(reminders.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe("Raté.");
  });
});
