import { describe, expect, it, vi } from "vitest";
import {
  autoPick,
  deriveCalendar,
  draftWeekRanges,
  loadDays,
  manualEmptyNights,
  missingItems,
  pickTeamGames,
  scheduleChanges,
  togglePick,
  weekEndOfDay,
} from "./rules";
import { emptyPayload, type CalendarGame, type DraftPayload, type DraftWeek } from "./schema";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BOS = id(1), NYK = id(2), LAL = id(3), DEN = id(4), MIA = id(5), CHI = id(6);
const abbr = new Map([["BOS", BOS], ["NYK", NYK], ["LAL", LAL]]);

const game = (ref: string, day: string, home: string, away: string): CalendarGame => ({
  ref,
  home,
  away,
  date: `${day}T23:00:00Z`,
});

const week = (weekEndDate: string, teams: string[], over: Partial<DraftWeek> = {}): DraftWeek => ({
  weekEndDate,
  name: "Semaine",
  question: "Qui ?",
  teams,
  publish: false,
  drawMode: null,
  ...over,
});

// Du lundi 04/01/2027 au mercredi 06/01/2027 : semaine close le lundi 11.
function daily(over: Partial<DraftPayload> = {}): DraftPayload {
  const base = emptyPayload("2026-12-28");
  return {
    ...base,
    calendar: { ...base.calendar, startsOn: "2027-01-04", endsOn: "2027-01-06" },
    calendarDays: {
      "2027-01-04": [game("1", "2027-01-04", BOS, DEN), game("2", "2027-01-04", NYK, MIA), game("3", "2027-01-04", DEN, CHI)],
      "2027-01-05": [game("4", "2027-01-05", BOS, NYK), game("5", "2027-01-05", LAL, DEN)],
      "2027-01-06": [game("6", "2027-01-06", DEN, CHI)],
    },
    drawMode: "TEAMS",
    weeks: [week("2027-01-11", ["BOS", "NYK"])],
    ...over,
  };
}

const run = (payload: DraftPayload, used: string[] = []) =>
  autoPick({ payload, teamIdByAbbreviation: abbr, usedRefs: new Set(used), seed: "s" });

describe("semaines", () => {
  it("la nuit du dimanche au lundi appartient à la semaine qui se termine", () => {
    expect(weekEndOfDay("2027-01-10")).toBe("2027-01-11"); // dimanche NY
    expect(weekEndOfDay("2027-01-11")).toBe("2027-01-18"); // lundi NY
    expect(weekEndOfDay("2027-01-04")).toBe("2027-01-11");
  });

  it("signale les semaines incomplètes", () => {
    const ranges = draftWeekRanges(daily());
    expect(ranges).toEqual([{ weekEndDate: "2027-01-11", days: ["2027-01-04", "2027-01-05", "2027-01-06"], incomplete: true }]);
  });
});

describe("choix automatique", () => {
  it("un seul match par soir, priorité au duel entre équipes de la semaine", () => {
    const picks = run(daily());
    expect(picks.filter((p) => p.day === "2027-01-05").map((p) => p.ref)).toEqual(["4"]);
    expect(picks.filter((p) => p.day === "2027-01-04")).toHaveLength(1);
    expect(picks.filter((p) => p.day === "2027-01-04")[0].ref).toMatch(/^[12]$/);
    expect(picks.some((p) => p.day === "2027-01-06")).toBe(false);
  });

  it("tous les matchs des équipes, le duel compté une fois", () => {
    const picks = run(daily({ onePerNight: false }));
    expect(picks.map((p) => p.ref)).toEqual(["1", "2", "4"]);
  });

  it("remplit au hasard un soir sans équipe de la semaine si demandé", () => {
    expect(run(daily({ fillEmptyNights: true })).filter((p) => p.day === "2027-01-06").map((p) => p.ref)).toEqual(["6"]);
  });

  it("garde les choix à la main et ne reprend pas un match retiré", () => {
    const manual = { ...game("3", "2027-01-04", DEN, CHI), day: "2027-01-04", manual: true };
    const picks = run(daily({ picks: [manual], excluded: ["4"], onePerNight: false }));
    expect(picks.map((p) => p.ref)).toEqual(expect.arrayContaining(["3", "2"]));
    expect(picks.map((p) => p.ref)).not.toContain("4");
    // Un seul par soir : le choix à la main suffit.
    expect(run(daily({ picks: [manual] })).filter((p) => p.day === "2027-01-04").map((p) => p.ref)).toEqual(["3"]);
  });

  it("écarte un match déjà utilisé et respecte le réglage de la semaine", () => {
    expect(run(daily(), ["4"]).filter((p) => p.day === "2027-01-05").map((p) => p.ref)).not.toContain("4");
    const manualWeek = daily({ weeks: [week("2027-01-11", ["BOS"], { drawMode: "MANUAL" })] });
    expect(run(manualWeek)).toEqual([]);
    const random = run(daily({ drawMode: "RANDOM" }));
    expect(random.map((p) => p.day)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06"]);
    expect(run(daily({ drawMode: "RANDOM" }))).toEqual(random); // reproductible
  });

  it("un jour sans match reste vide", () => {
    const base = daily();
    const picks = run({ ...base, calendar: { ...base.calendar, offDays: ["2027-01-05"] } });
    expect(picks.some((p) => p.day === "2027-01-05")).toBe(false);
  });
});

describe("choix à la main", () => {
  it("coche, décoche et prend tous les matchs d'une équipe", () => {
    const on = togglePick({ picks: [], excluded: [] }, "2027-01-04", game("1", "2027-01-04", BOS, DEN), true);
    expect(on.picks[0]).toMatchObject({ ref: "1", manual: true });
    const off = togglePick(on, "2027-01-04", game("1", "2027-01-04", BOS, DEN), false);
    expect(off).toEqual({ picks: [], excluded: ["1"] });
    expect(pickTeamGames(daily(), BOS, new Set()).picks.map((p) => p.ref)).toEqual(["1", "4"]);
  });
});

describe("manques", () => {
  const input = {
    type: "DAILY_MATCH" as const,
    name: "Test",
    today: "2026-12-28",
    nowMs: Date.parse("2026-12-28T12:00:00Z"),
    usedRefs: new Set<string>(),
    activeCompetitionName: null,
  };

  it("bloque sans nom, sans match ou avec une compétition active", () => {
    const { blocking } = missingItems({ ...input, name: " ", activeCompetitionName: "Cup", payload: daily() });
    expect(blocking.join(" ")).toMatch(/nom.*Cup.*Aucun match/);
  });

  it("bloque une semaine nommée sans question, pas une semaine réduite à ses équipes", () => {
    const week = { weekEndDate: "2027-01-11", name: "", question: "", teams: ["GSW"], publish: false, drawMode: null };
    const check = (patch: Partial<typeof week>) =>
      missingItems({ ...input, payload: { ...daily(), weeks: [{ ...week, ...patch }] } });
    expect(check({ name: "Janvier S2" }).blocking.join(" ")).toContain("Semaines à compléter : 4 – 10 janv. (question)");
    const teamsOnly = check({});
    expect(teamsOnly.blocking.join(" ")).not.toContain("à compléter");
    expect(teamsOnly.warnings.join(" ")).toContain("non créée");
  });

  it("avertit des soirs vides sans bloquer", () => {
    const payload = daily();
    payload.picks = run(payload);
    const result = missingItems({ ...input, payload });
    expect(result.blocking).toEqual([]);
    expect(result.warnings.join(" ")).toMatch(/Soirs sans match : 06\/01/);
  });

  it("refuse un match commencé ou une équipe deux fois le même soir", () => {
    const picks = ["1", "3"].map((ref, i) => ({
      ...game(ref, "2027-01-04", DEN, i ? CHI : BOS),
      day: "2027-01-04",
      manual: true,
    }));
    const result = missingItems({ ...input, nowMs: Date.parse("2027-02-01T00:00:00Z"), payload: daily({ picks }) });
    expect(result.blocking.join(" ")).toMatch(/commencés.*deux fois/);
  });

  it("Cup et Playoffs : affiches complètes et sans doublon", () => {
    const cup = emptyPayload("2026-12-28");
    cup.calendar.roundWindows = { CUP_QUARTERS: ["2027-01-04"], CUP_SEMIS: ["2027-01-03"], CUP_FINAL: ["2027-01-08"] };
    cup.cup[0] = { a: BOS, b: BOS, ref: null, date: null };
    expect(missingItems({ ...input, type: "NBA_CUP", payload: cup }).blocking.join(" ")).toMatch(/se suivre.*1 sur 4.*deux fois/);
    const playoffs = missingItems({ ...input, type: "PLAYOFFS", payload: emptyPayload("2026-12-28") }).blocking.join(" ");
    expect(playoffs).toMatch(/Date de début.*0 sur 8/);
  });
});

describe("dates écrites pour Cup et Playoffs", () => {
  it("reprend les jours des tours", () => {
    const payload = emptyPayload("2026-12-28");
    payload.calendar.roundWindows = { CUP_QUARTERS: ["2027-01-05", "2027-01-04"], CUP_SEMIS: ["2027-01-08"], CUP_FINAL: ["2027-01-11"] };
    expect(deriveCalendar("NBA_CUP", payload, "2026-12-28")).toMatchObject({
      startsOn: "2027-01-04",
      endsOn: "2027-01-11",
      publishFrom: "2026-12-28",
      offDays: [],
    });
  });
});

describe("calendrier et horaires", () => {
  it("arrête le chargement sous le seuil de quota", async () => {
    const fetchDay = vi.fn(async () => ({ games: [], requestsRemaining: 40 }));
    const result = await loadDays(["a", "b", "c"], fetchDay, 50);
    expect(fetchDay).toHaveBeenCalledTimes(1);
    expect(Object.keys(result.days)).toEqual(["a"]);
    expect(result.stopped).toMatch(/limité à 100 lectures/);
  });

  it("garde les jours chargés avant une panne", async () => {
    const fetchDay = vi
      .fn()
      .mockResolvedValueOnce({ games: [], requestsRemaining: 500 })
      .mockRejectedValueOnce(new Error("x"));
    const result = await loadDays(["a", "b"], fetchDay, 50);
    expect(Object.keys(result.days)).toEqual(["a"]);
    expect(result.stopped).toMatch(/injoignable/);
  });

  it("signale un horaire changé ou un match disparu, pas un jour non relu", () => {
    const selected = [
      { ref: "1", day: "d", date: "2027-01-04T23:00:00Z" },
      { ref: "2", day: "d", date: "2027-01-04T23:00:00Z" },
      { ref: "3", day: "autre", date: "2027-01-04T23:00:00Z" },
    ];
    const changes = scheduleChanges(selected, { d: [{ ref: "1", date: "2027-01-05T00:30:00Z", home: BOS, away: NYK }] });
    expect(changes.map((c) => [c.ref, c.kind])).toEqual([["1", "moved"], ["2", "gone"]]);
  });
});

describe("manualEmptyNights", () => {
  const base = () => {
    const payload = emptyPayload("2027-01-01");
    payload.calendar.startsOn = "2027-01-11";
    payload.calendar.endsOn = "2027-01-13";
    return payload;
  };

  it("ferme les soirs vides d'une semaine à la main quand le reste est tiré au sort", () => {
    const payload = base();
    payload.drawMode = "RANDOM";
    payload.weeks = [
      { weekEndDate: weekEndOfDay("2027-01-11"), name: "", question: "", teams: [], publish: false, drawMode: "MANUAL" },
    ];
    expect(manualEmptyNights(payload)).toEqual(["2027-01-11", "2027-01-12", "2027-01-13"]);
  });

  it("ne ferme rien sans tirage au sort", () => {
    expect(manualEmptyNights(base())).toEqual([]);
  });
});
