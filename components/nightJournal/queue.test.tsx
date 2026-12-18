// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { useEffect } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import {
  WeeklyPopupProvider,
  useIsNightJournalBusy,
  useIsRecapReplacedByJournal,
  useIsWeeklyPopupOpen,
  useSetNightJournalPhase,
  type NightJournalPhase,
} from "@/components/weeklyPopup/WeeklyPopupProvider";

afterEach(cleanup);

const handle: { setPhase: (p: NightJournalPhase) => void } = { setPhase: () => {} };
const setPhase = (p: NightJournalPhase) => handle.setPhase(p);
function Probe() {
  const set = useSetNightJournalPhase();
  useEffect(() => {
    handle.setPhase = set;
  }, [set]);
  return (
    <p data-testid="probe">
      {[useIsNightJournalBusy(), useIsRecapReplacedByJournal(), useIsWeeklyPopupOpen()].join(",")}
    </p>
  );
}
const read = () => screen.getByTestId("probe").textContent;

describe("file des popups : Journal de la nuit", () => {
  it("désactivé : n'occupe jamais la file", () => {
    render(<WeeklyPopupProvider><Probe /></WeeklyPopupProvider>);
    expect(read()?.split(",").slice(0, 2)).toEqual(["false", "false"]);
  });

  it("en attente puis affiché : les autres popups et le récap patientent", () => {
    render(<WeeklyPopupProvider journalEnabled><Probe /></WeeklyPopupProvider>);
    expect(read()).toBe("true,true,true");
    act(() => setPhase("showing"));
    expect(read()).toBe("true,true,true");
  });

  it("fermé : la file se libère mais le récap reste remplacé pour la session", () => {
    render(<WeeklyPopupProvider journalEnabled><Probe /></WeeklyPopupProvider>);
    act(() => setPhase("closed"));
    expect(read()?.split(",").slice(0, 2)).toEqual(["false", "true"]);
  });

  it("rien à montrer : le récap reprend sa place", () => {
    render(<WeeklyPopupProvider journalEnabled><Probe /></WeeklyPopupProvider>);
    act(() => setPhase("none"));
    expect(read()?.split(",").slice(0, 2)).toEqual(["false", "false"]);
  });
});
