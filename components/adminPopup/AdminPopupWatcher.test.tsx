// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AdminPopupWatcher } from "./AdminPopupWatcher";
import {
  WeeklyPopupProvider,
  useSetAnnouncementPopupOpen,
  useIsWeeklyPopupOpen,
  useSetNbaCupPopupOpen,
  useSetOnboardingGuideOpen,
  useSetWeeklyPopupOpen,
  useSetXmasCupPopupOpen,
} from "@/components/weeklyPopup/WeeklyPopupProvider";
import { getMyAdminPopup } from "@/lib/actions/my-admin-popup";
import { useEffect } from "react";
import { WeeklyPopupWatcher } from "@/components/weeklyPopup/WeeklyPopupWatcher";
import { getMyWeeklyPopup } from "@/lib/actions/weekly-popup";

vi.mock("@/lib/actions/my-admin-popup", () => ({ getMyAdminPopup: vi.fn() }));
vi.mock("@/lib/actions/weekly-popup", () => ({ getMyWeeklyPopup: vi.fn(), markWeeklyPopupSeen: vi.fn() }));
vi.mock("@/components/weeklyPopup/WeeklyPopupCard", () => ({ WeeklyPopupCard: () => null }));
vi.mock("@/lib/tour/state", () => ({ isTourPending: () => false, isTourHoldingPopups: () => false, subscribeTourStorage: () => () => {} }));

const read = vi.mocked(getMyAdminPopup);
const popup = { id: "a1", title: "Joyeux Noël", body: "Bonne soirée", url: null };

/** Libère le reste de la file ; « occupée » reflète ce que voient récap et badges. */
type QueueProps = { cupBusy?: boolean; weekly?: boolean; announcementBusy?: boolean };
function Queue({ cupBusy = false, weekly = false, announcementBusy = false }: QueueProps) {
  const setGuide = useSetOnboardingGuideOpen();
  const setNba = useSetNbaCupPopupOpen();
  const setXmas = useSetXmasCupPopupOpen();
  const setAnnouncement = useSetAnnouncementPopupOpen();
  const setWeekly = useSetWeeklyPopupOpen();
  useEffect(() => {
    setGuide(false);
    setNba(cupBusy);
    setXmas(false);
    setAnnouncement(announcementBusy);
    if (!weekly) setWeekly(false);
  }, [cupBusy, weekly, announcementBusy, setGuide, setNba, setXmas, setAnnouncement, setWeekly]);
  return <p data-testid="queue">{useIsWeeklyPopupOpen() ? "occupée" : "libre"}</p>;
}

const tree = (cupBusy = false, announcementBusy = false) => (
  <WeeklyPopupProvider>
    <Queue cupBusy={cupBusy} announcementBusy={announcementBusy} />
    <AdminPopupWatcher />
  </WeeklyPopupProvider>
);
const queue = () => screen.getByTestId("queue").textContent;
const tick = () => act(() => vi.advanceTimersByTimeAsync(800));

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  read.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AdminPopupWatcher", () => {
  it("affiche l'annonce une seule fois et libère la file à la fermeture", async () => {
    read.mockResolvedValue(popup);
    render(tree());
    await tick();
    expect(screen.getByRole("dialog").textContent).toContain("Bonne soirée");
    expect(queue()).toBe("occupée");

    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(queue()).toBe("libre");

    cleanup();
    render(tree());
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(queue()).toBe("libre");
  });

  it("propose « Voir » quand un lien est fourni", async () => {
    read.mockResolvedValue({ ...popup, url: "/play" });
    render(tree());
    await tick();
    expect(screen.getByRole("link", { name: "Voir" }).getAttribute("href")).toBe("/play");
  });

  it("attend la popup NBA Cup", async () => {
    read.mockResolvedValue(popup);
    const view = render(tree(true));
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(tree(false));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("attend la popup d'annonce d'une compétition", async () => {
    read.mockResolvedValue(popup);
    const view = render(tree(false, true));
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(tree(false, false));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("passe avant la popup hebdo, qui s'affiche après sa fermeture", async () => {
    read.mockResolvedValue(popup);
    vi.mocked(getMyWeeklyPopup).mockResolvedValue({
      popupId: "w1",
      weekEndDate: "2026-12-20",
      popup: { titre: "Classement de la semaine" },
    } as Awaited<ReturnType<typeof getMyWeeklyPopup>>);
    render(
      <WeeklyPopupProvider>
        <Queue weekly />
        <AdminPopupWatcher />
        <WeeklyPopupWatcher />
      </WeeklyPopupProvider>,
    );
    await tick();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog").textContent).toContain("Joyeux Noël");

    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.getByRole("dialog").textContent).toContain("Classement de la semaine");
  });

  it.each([
    ["rien à montrer", () => read.mockResolvedValue(null)],
    ["lecture en erreur", () => read.mockRejectedValue(new Error("réseau"))],
    ["coupe-circuit", () => window.localStorage.setItem("admin-popup:disabled", "1")],
  ])("libère la file : %s", async (_label, arrange) => {
    arrange();
    render(tree());
    expect(queue()).toBe("occupée");
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(queue()).toBe("libre");
  });
});
