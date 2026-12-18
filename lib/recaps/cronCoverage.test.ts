import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recapBoundaryIso, recapSendIso } from "./period";

// Les crons /api/recaps (vercel.json, en UTC) doivent tomber sur la fin de la nuit
// (génération du Journal) ET sur l'heure d'envoi, été comme hiver : Paris = UTC+2
// l'été, UTC+1 l'hiver.
const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
const utcHours = vercel.crons
  .filter((cron) => cron.path === "/api/recaps")
  .map((cron) => Number(cron.schedule.split(" ")[1]));

const hourOf = (iso: string) => new Date(iso).getUTCHours();

describe("crons /api/recaps : bascule été / hiver", () => {
  for (const [label, date] of [
    ["été (CEST, UTC+2)", "2026-07-15"],
    ["hiver (CET, UTC+1)", "2026-12-18"],
  ] as const) {
    it(`${label} : un passage à la fin de la nuit et un à l'envoi`, () => {
      expect(utcHours).toContain(hourOf(recapBoundaryIso(date)));
      expect(utcHours).toContain(hourOf(recapSendIso(date)));
    });
    it(`${label} : un passage de rattrapage après l'envoi`, () => {
      expect(utcHours).toContain(hourOf(recapSendIso(date)) + 1);
    });
  }

  it("heures Paris : 9h (fin de nuit) et 10h (envoi) = 7h/8h UTC en été, 8h/9h UTC en hiver", () => {
    expect([hourOf(recapBoundaryIso("2026-07-15")), hourOf(recapSendIso("2026-07-15"))]).toEqual([7, 8]);
    expect([hourOf(recapBoundaryIso("2026-12-18")), hourOf(recapSendIso("2026-12-18"))]).toEqual([8, 9]);
  });

  it("le secours GitHub couvre l'envoi (10h Paris) été comme hiver", () => {
    const yml = readFileSync(".github/workflows/recaps.yml", "utf8");
    const hours = /cron:\s*"\d+ ([\d,]+) \* \* \*"/.exec(yml)?.[1].split(",").map(Number) ?? [];
    expect(hours).toContain(hourOf(recapSendIso("2026-07-15")));
    expect(hours).toContain(hourOf(recapSendIso("2026-12-18")));
  });
});
