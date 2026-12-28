// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyPayload, type DraftPayload } from "@/lib/drafts/schema";
import { MatchesStep, type StepProps } from "./steps";

vi.mock("@/lib/actions/admin-weekly-theme", () => ({ saveWeeklyTheme: vi.fn(), unpublishWeeklyTheme: vi.fn() }));
afterEach(cleanup);

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const base = emptyPayload("2026-12-28");
const calendar = { ...base.calendar, startsOn: "2027-01-05", endsOn: "2027-01-05" };
const week = { weekEndDate: "2027-01-11", name: "", question: "", teams: ["GSW"], publish: false, drawMode: null };
const calendarDays = { "2027-01-05": [{ ref: "1", date: "2027-01-06T00:00:00.000Z", home: A, away: B }] };

function show(patch: Partial<DraftPayload>) {
  const update = vi.fn();
  const props = {
    type: "DAILY_MATCH",
    draftId: "d",
    payload: { ...base, calendar, weeks: [week], ...patch },
    update,
    context: {
      today: "2026-12-28",
      usedRefs: [],
      teams: [
        { id: A, abbreviation: "GSW", name: "Golden State Warriors" },
        { id: B, abbreviation: "HOU", name: "Houston Rockets" },
      ],
    },
    busy: false,
    feedback: null,
    loadCalendar: vi.fn(),
  } as unknown as StepProps;
  render(<MatchesStep {...props} />);
  return { update, button: screen.getByRole<HTMLButtonElement>("button", { name: "Proposer les matchs" }) };
}

describe("MatchesStep : proposer les matchs", () => {
  it("explique le blocage en mode « À la main »", () => {
    expect(show({ drawMode: "MANUAL", calendarDays }).button.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("Équipes de la semaine");
  });

  it("demande de charger le calendrier", () => {
    expect(show({ drawMode: "TEAMS" }).button.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("charge d'abord le calendrier");
  });

  it("propose les matchs des équipes de la semaine", () => {
    const { update, button } = show({ drawMode: "TEAMS", calendarDays });
    fireEvent.click(button);
    expect(update.mock.calls[0][0].picks).toHaveLength(1);
  });

  it("signale une semaine « À la main » et la remet sur le réglage commun", () => {
    const { update } = show({ drawMode: "TEAMS", calendarDays, weeks: [{ ...week, drawMode: "MANUAL" }] });
    fireEvent.click(screen.getByRole("button", { name: "Suivre le réglage de la compétition" }));
    expect(update).toHaveBeenCalledWith({ weeks: [week] });
  });
});
