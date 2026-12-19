// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WeeklyPopupProvider } from "@/components/weeklyPopup/WeeklyPopupProvider";
import { sampleNightJournalView } from "@/lib/nightJournal/sampleView";
import { NightJournalWatcher } from "./NightJournalWatcher";
import { ReopenJournalButton } from "./ReopenJournalButton";
import type { NightJournalSource } from "./types";

vi.mock("@/components/weeklyPopup/WeeklyPopupProvider", async (orig) => {
  const mod = await orig<typeof import("@/components/weeklyPopup/WeeklyPopupProvider")>();
  return { ...mod, useIsOnboardingGuideOpen: () => false, useIsGuidedTourOpen: () => false };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
});

function setup(autoShow: boolean, withEdition = true) {
  const markSeen = vi.fn(async () => {});
  const source: NightJournalSource = {
    load: async () => (withEdition ? { view: { ...sampleNightJournalView(), autoShow }, names: {} } : null),
    markSeen,
  };
  render(
    <WeeklyPopupProvider journalEnabled>
      <NightJournalWatcher enabled source={source} />
      <ReopenJournalButton />
    </WeeklyPopupProvider>,
  );
  return { markSeen };
}

async function flushLoad() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
}

describe("bouton « Revoir le Journal de la nuit »", () => {
  it("absent tant qu'aucune édition n'est chargée, et sans édition", async () => {
    vi.useFakeTimers();
    setup(false, false);
    expect(screen.queryByRole("button", { name: "Revoir le Journal de la nuit" })).toBeNull();
    await flushLoad();
    expect(screen.queryByRole("button", { name: "Revoir le Journal de la nuit" })).toBeNull();
  });

  it("rouvre l'édition déjà vue et la marque vue depuis l'historique", async () => {
    vi.useFakeTimers();
    const { markSeen } = setup(false);
    await flushLoad();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Revoir le Journal de la nuit" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Fermer" })[0]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(markSeen).toHaveBeenCalledWith(expect.anything(), "history");
  });
});
