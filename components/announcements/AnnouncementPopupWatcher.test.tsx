// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AnnouncementPopupWatcher } from "./AnnouncementPopupWatcher";
import { getMyAnnouncementPopup } from "@/lib/actions/announcement-popup";
import type { AnnouncementPopupState } from "@/lib/announcements/popup";

vi.mock("@/lib/actions/announcement-popup", () => ({ getMyAnnouncementPopup: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/play" }));
vi.mock("@/lib/tour/state", () => ({
  isTourHoldingPopups: () => false,
  isTourBracketSeen: () => false,
  subscribeTourStorage: () => () => {},
}));

const read = vi.mocked(getMyAnnouncementPopup);
const popup: AnnouncementPopupState = {
  competitionId: "c1",
  audience: "user",
  title: "Nouvelle compétition",
  body: "C'est parti",
  button: "Jouer",
  href: "/play",
  deadline: null,
  bracket: false,
};

/** Nouvelle visite : session vide, plusieurs jours plus tard. */
async function visit() {
  cleanup();
  window.sessionStorage.clear();
  vi.setSystemTime(Date.now() + 3 * 86_400_000);
  render(<AnnouncementPopupWatcher />);
  await act(() => vi.advanceTimersByTimeAsync(800));
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  read.mockReset();
  read.mockResolvedValue(popup);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("« Ne plus afficher » masque l'annonce pour de bon, sauf celle d'une autre compétition", async () => {
  await visit();
  fireEvent.click(screen.getByRole("button", { name: "Ne plus afficher" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  await visit();
  expect(screen.queryByRole("dialog")).toBeNull();

  read.mockResolvedValue({ ...popup, competitionId: "c2" });
  await visit();
  expect(screen.queryByRole("dialog")).not.toBeNull();
});

it("« Me rappeler plus tard » la laisse revenir", async () => {
  await visit();
  fireEvent.click(screen.getByRole("button", { name: "Me rappeler plus tard" }));
  await visit();
  expect(screen.queryByRole("dialog")).not.toBeNull();
});
