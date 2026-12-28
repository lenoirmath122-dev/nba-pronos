import { describe, expect, it } from "vitest";
import { cupRoundAllowsDay } from "./cupWindows";
import { publicationRules, resolveCompetitionSettings, type CompetitionSettingsRow } from "./settings";
import { cronDrawDays, daysBetween, validateRange } from "../dailyMatch/draw";
import { dailyPublishAt, dailyPublishDay } from "../dates/paris";
import { effectiveNbaCupDeadline } from "../nbaCupPopup/eligibility";
import { unpublishedDailySeriesIds } from "../queries/dailyVisibility";

// Migration pas appliquée (colonnes absentes) et migration appliquée sans
// réglage (NULL partout) : même comportement qu'avant les colonnes.
const EMPTY: [string, CompetitionSettingsRow][] = [
  ["colonnes absentes", {}],
  [
    "colonnes NULL",
    {
      starts_on: null,
      ends_on: null,
      off_days: null,
      publish_from: null,
      publish_window_days: null,
      round_windows: null,
      draw_mode: null,
    },
  ],
];
const none = () => false;

describe.each(EMPTY)("Christmas Cup inchangée (%s)", (_label, row) => {
  const { publication, draw } = resolveCompetitionSettings(row);

  it("jours tirables : du 17 au 25/12, pas un de plus", () => {
    expect(validateRange("2026-12-17", "2026-12-25", none, draw)).toEqual([]);
    expect(validateRange("2026-12-16", "2026-12-17", none, draw)).not.toEqual([]);
    expect(validateRange("2026-12-25", "2026-12-26", none, draw)).not.toEqual([]);
    expect(draw.offDays).toEqual(["2026-12-24"]);
  });

  it("jamais de tirage par le cron", () => {
    for (const today of daysBetween("2026-12-01", "2026-12-31")) expect(cronDrawDays(today, draw)).toEqual([]);
  });

  it("jours de publication : tout le bloc le 14/12, D-11 ensuite", () => {
    for (const day of daysBetween("2026-12-14", "2026-12-25")) {
      expect(dailyPublishDay(day, publication)).toBe("2026-12-14");
      expect(dailyPublishAt(day, publication)).toBe("2026-12-14T09:00:00.000Z");
    }
    expect(dailyPublishDay("2026-12-30", publication)).toBe("2026-12-19");
    expect(dailyPublishDay("2026-12-13", publication)).toBe("2026-12-13");
  });

  it("matchs visibles", () => {
    const series = daysBetween("2026-12-17", "2026-12-25").map((day) => ({
      id: day,
      slot_index: Number(day.replaceAll("-", "")),
      competition_id: "xmas",
    }));
    const rules = publicationRules([{ id: "xmas", ...row }]);
    expect(unpublishedDailySeriesIds(series, Date.parse("2026-12-14T08:59:59Z"), rules)).toHaveLength(9);
    expect(unpublishedDailySeriesIds(series, Date.parse("2026-12-14T09:00:00Z"), rules)).toEqual([]);
  });
});

describe.each(EMPTY)("NBA Cup inchangée (%s)", (_label, row) => {
  const { cupWindows } = resolveCompetitionSettings(row);

  it("fenêtres officielles de chaque tour", () => {
    expect(cupWindows).toEqual({
      CUP_QUARTERS: ["2026-12-04", "2026-12-05"],
      CUP_SEMIS: ["2026-12-08", "2026-12-09"],
      CUP_FINAL: ["2026-12-11"],
    });
    expect(cupRoundAllowsDay("CUP_QUARTERS", "2026-12-04", cupWindows)).toBe(true);
    expect(cupRoundAllowsDay("CUP_QUARTERS", "2026-12-06", cupWindows)).toBe(false);
    expect(cupRoundAllowsDay("CUP_FINAL", "2026-12-11", cupWindows)).toBe(true);
    expect(cupRoundAllowsDay("FIRST_ROUND", "2026-04-20", cupWindows)).toBe(true);
  });

  it("repli de la date limite : début du 1er jour des quarts (heure NY)", () => {
    expect(effectiveNbaCupDeadline(null, cupWindows)).toBe("2026-12-04T05:00:00.000Z");
  });
});

describe("réglages personnalisés", () => {
  const custom = resolveCompetitionSettings({
    starts_on: "2027-01-10",
    ends_on: "2027-01-20",
    off_days: ["2027-01-15"],
    publish_from: "2027-01-08",
    publish_window_days: 3,
    draw_mode: "RANDOM",
    round_windows: { CUP_QUARTERS: ["2027-12-07", "2027-12-06"] },
  });

  it("bornes du tirage", () => {
    expect(validateRange("2027-01-10", "2027-01-19", none, custom.draw)).toEqual([]);
    expect(validateRange("2027-01-09", "2027-01-10", none, custom.draw)).not.toEqual([]);
    expect(validateRange("2027-01-20", "2027-01-21", none, custom.draw)).not.toEqual([]);
  });

  it("tirage au sort : jours à venir dans les bornes, sans les jours sautés", () => {
    expect(cronDrawDays("2027-01-12", custom.draw)).toEqual(
      daysBetween("2027-01-12", "2027-01-20").filter((day) => day !== "2027-01-15"),
    );
    expect(cronDrawDays("2027-01-21", custom.draw)).toEqual([]);
  });

  it("MANUAL : pas de tirage", () => {
    const { draw } = resolveCompetitionSettings({ starts_on: "2027-01-10", ends_on: "2027-01-20", draw_mode: "MANUAL" });
    expect(cronDrawDays("2027-01-12", draw)).toEqual([]);
  });

  it("tableau de jours sautés vide : aucun jour sauté", () => {
    expect(resolveCompetitionSettings({ off_days: [] }).draw.offDays).toEqual([]);
  });

  it("publication : premier jour et fenêtre de la compétition", () => {
    expect(dailyPublishDay("2027-01-10", custom.publication)).toBe("2027-01-08");
    expect(dailyPublishDay("2027-01-20", custom.publication)).toBe("2027-01-18");
  });

  it("tours renseignés remplacés, les autres gardent le repli", () => {
    expect(cupRoundAllowsDay("CUP_QUARTERS", "2027-12-06", custom.cupWindows)).toBe(true);
    expect(cupRoundAllowsDay("CUP_QUARTERS", "2026-12-04", custom.cupWindows)).toBe(false);
    expect(cupRoundAllowsDay("CUP_SEMIS", "2026-12-08", custom.cupWindows)).toBe(true);
    expect(effectiveNbaCupDeadline(null, custom.cupWindows)).toBe("2027-12-06T05:00:00.000Z");
  });

  it("valeurs illisibles : repli", () => {
    const broken = resolveCompetitionSettings({
      publish_window_days: 0,
      publish_from: "bientôt",
      round_windows: { CUP_FINAL: [] },
    });
    expect(broken).toEqual(resolveCompetitionSettings(null));
  });

  it("chaque compétition garde sa règle ; règle inconnue : masqué", () => {
    const series = [
      { id: "old", slot_index: 20261217, competition_id: "xmas" },
      { id: "new", slot_index: 20270120, competition_id: "january" },
      { id: "unknown", slot_index: 20261217, competition_id: "nouvelle" },
    ];
    const rules = publicationRules([
      { id: "xmas" },
      { id: "january", publish_from: "2027-01-08", publish_window_days: 3 },
    ]);
    expect(unpublishedDailySeriesIds(series, Date.parse("2027-01-17T12:00:00Z"), rules)).toEqual(["new", "unknown"]);
  });
});
