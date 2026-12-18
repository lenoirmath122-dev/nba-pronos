// @vitest-environment jsdom
import { TOUR_DISABLED_KEY } from "@/lib/tour/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { useEffect } from "react";
import { WeeklyPopupProvider, useSetOnboardingGuideOpen } from "@/components/weeklyPopup/WeeklyPopupProvider";
// La popup elle-même est testée dans NightJournal.test.tsx : ici seule compte l'ouverture par le Watcher.
vi.mock("./NightJournalPopup", () => ({
  NightJournalPopup: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      Fermer
    </button>
  ),
}));

import { NightJournalWatcher } from "./NightJournalWatcher";
import { sampleSource } from "./sampleSource";
import type { NightJournalSource } from "./types";

beforeEach(() => {
  // Le guide d'arrivée passe avant le Journal : coupé ici (clé posée par les tests e2e).
  window.localStorage.setItem(TOUR_DISABLED_KEY, "1");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

async function sourceWith(autoShow: boolean) {
  const payload = await sampleSource.load();
  const markSeen = vi.fn(async (_view: unknown, _source?: string) => {});
  const source: NightJournalSource = { load: async () => ({ ...payload!, view: { ...payload!.view, autoShow } }), markSeen };
  return { source, markSeen };
}

/** Le guide d'arrivée se déclare fermé au montage (sans lui le Provider le croit ouvert). */
function GuideClosed() {
  const set = useSetOnboardingGuideOpen();
  useEffect(() => set(false), [set]);
  return null;
}

const mount = (source: NightJournalSource) =>
  render(
    <WeeklyPopupProvider journalEnabled>
      <GuideClosed />
      <NightJournalWatcher enabled source={source} />
    </WeeklyPopupProvider>,
  );

describe("lien profond du Journal (notification)", { timeout: 15000 }, () => {
  it("?journal=push ouvre le Journal même hors affichage automatique, marque la vue « push » et retire le paramètre", async () => {
    window.history.replaceState(null, "", "/home?journal=push");
    const { source, markSeen } = await sourceWith(false);
    mount(source);
    const close = await screen.findByRole("button", { name: "Fermer" }, { timeout: 4500 });
    expect(window.location.search).toBe("");
    fireEvent.click(close);
    await waitFor(() => expect(markSeen).toHaveBeenCalledTimes(1));
    expect(markSeen.mock.calls[0][1]).toBe("push");
  });

  it("?journal=email marque la vue « email »", async () => {
    window.history.replaceState(null, "", "/home?journal=email&utm_source=email");
    const { source, markSeen } = await sourceWith(false);
    mount(source);
    fireEvent.click(await screen.findByRole("button", { name: "Fermer" }, { timeout: 4500 }));
    await waitFor(() => expect(markSeen).toHaveBeenCalled());
    expect(markSeen.mock.calls[0][1]).toBe("email");
    expect(window.location.search).toBe("?utm_source=email");
  });

  it("sans paramètre et hors fenêtre d'affichage : rien, et une ouverture automatique garde la source « auto »", async () => {
    const hidden = await sourceWith(false);
    mount(hidden.source);
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole("button", { name: "Fermer" })).toBeNull();
    cleanup();
    const auto = await sourceWith(true);
    mount(auto.source);
    fireEvent.click(await screen.findByRole("button", { name: "Fermer" }, { timeout: 4500 }));
    await waitFor(() => expect(auto.markSeen).toHaveBeenCalled());
    expect(auto.markSeen.mock.calls[0][1]).toBe("auto");
  });
});
