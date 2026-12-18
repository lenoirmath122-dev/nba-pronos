import { describe, expect, it, vi } from "vitest";
import { ensureNightJournal } from "./ensure";
import { recapSendIso } from "@/lib/recaps/period";

describe("ensureNightJournal", () => {
  const sendMs = Date.parse(recapSendIso("2026-12-18"));
  const run = (nowMs: number, force = false) => {
    const tasks: (() => Promise<void>)[] = [];
    const generate = vi.fn(async (recapDate: string) => ({ action: "skipped" as const, recapDate, reason: "test" }));
    const res = ensureNightJournal(nowMs, { force, deps: { schedule: (t) => tasks.push(t), generate } });
    return { res, tasks, generate };
  };

  it("n'agit pas avant l'heure d'envoi du récap (RECAP_SEND_HOUR)", () => {
    const { res, tasks } = run(sendMs - 60_000);
    expect(res).toMatchObject({ action: "none", recapDate: "2026-12-18" });
    expect(tasks).toHaveLength(0);
  });

  it("planifie la génération dès l'heure d'envoi, pour la date du jour", async () => {
    const { res, tasks, generate } = run(sendMs);
    expect(res).toEqual({ action: "scheduled", recapDate: "2026-12-18" });
    expect(tasks).toHaveLength(1);
    await tasks[0]();
    expect(generate).toHaveBeenCalledWith("2026-12-18", sendMs);
  });

  it("force ignore l'heure d'envoi mais jamais la fin de la nuit (10h)", () => {
    expect(run(Date.parse("2026-12-18T08:00:00.000Z"), true).res).toMatchObject({ action: "none" }); // 9h Paris
    expect(run(Date.parse("2026-12-18T09:30:00.000Z"), true).res).toMatchObject({ action: "scheduled" }); // 10h30 Paris
  });

  it("ne laisse jamais remonter une exception de la génération", async () => {
    const tasks: (() => Promise<void>)[] = [];
    ensureNightJournal(sendMs, { deps: { schedule: (t) => tasks.push(t), generate: async () => { throw new Error("boum"); } } });
    await expect(tasks[0]()).resolves.toBeUndefined();
  });
});
