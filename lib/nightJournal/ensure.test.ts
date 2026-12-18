import { describe, expect, it, vi } from "vitest";
import { ensureNightJournal, type EnsureNightJournalDeps } from "./ensure";
import { recapBoundaryIso, recapSendIso } from "@/lib/recaps/period";
import type { GenerateResult } from "./generate";

// Séquencement du Journal : pré-génération avant l'heure d'envoi, génération attendue
// (bornée) à l'heure d'envoi, alerte admin à l'envoi. Aucune heure en dur : tout part
// de recapBoundaryIso / recapSendIso.
describe("ensureNightJournal", () => {
  const DATE = "2026-12-18";
  const boundaryMs = Date.parse(recapBoundaryIso(DATE));
  const sendMs = Date.parse(recapSendIso(DATE));
  const generated: GenerateResult = { action: "generated", editionId: "e1", version: 1, status: "DRAFT", recapDate: DATE, fallbacks: 0, costUsd: 0 };

  const setup = (over: { generate?: EnsureNightJournalDeps["generate"]; waitMs?: number } = {}) => {
    const tasks: (() => Promise<void>)[] = [];
    const generate = vi.fn(over.generate ?? (async () => generated));
    const alert = vi.fn(async () => ({ sent: true, state: "DRAFT" as const }));
    const deps: EnsureNightJournalDeps = { schedule: (t) => tasks.push(t), generate, alert, waitMs: over.waitMs ?? 5_000 };
    return { tasks, generate, alert, run: (nowMs: number, force = false) => ensureNightJournal(nowMs, { force, deps }) };
  };

  it("n'agit pas avant la fin de la nuit (10h Paris)", async () => {
    const { run, tasks, generate } = setup();
    expect(await run(boundaryMs - 60_000)).toMatchObject({ action: "none", recapDate: DATE });
    expect(tasks).toHaveLength(0);
    expect(generate).not.toHaveBeenCalled();
  });

  it("force n'ignore jamais la fin de la nuit", async () => {
    const { run } = setup();
    expect(await run(boundaryMs - 60_000, true)).toMatchObject({ action: "none" });
  });

  it("passage pré-envoi : génération dans after(), sans attendre ni alerter", async () => {
    const { run, tasks, generate, alert } = setup();
    const res = await run(boundaryMs + 60_000);
    expect(res).toEqual({ action: "scheduled", recapDate: DATE });
    expect(generate).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);
    await tasks[0]();
    expect(generate).toHaveBeenCalledWith(DATE, boundaryMs + 60_000, { retryBlocked: true });
    expect(alert).not.toHaveBeenCalled();
  });

  it("passage d'envoi : génération attendue AVANT le retour, puis alerte admin", async () => {
    const order: string[] = [];
    const { run, tasks, alert } = setup({
      generate: async () => {
        await new Promise((r) => setTimeout(r, 20));
        order.push("generated");
        return generated;
      },
    });
    alert.mockImplementation(async () => {
      order.push("alert");
      return { sent: true, state: "DRAFT" as const };
    });
    const res = await run(sendMs);
    order.push("returned");
    expect(res).toEqual({ action: "ready", recapDate: DATE, result: generated, alerted: true });
    expect(order).toEqual(["generated", "alert", "returned"]);
    expect(tasks).toHaveLength(0);
    expect(alert).toHaveBeenCalledWith(DATE, sendMs, { generationFailed: false });
  });

  it("force équivaut à un passage d'envoi (après la nuit)", async () => {
    const { run, generate } = setup();
    expect((await run(boundaryMs + 60_000, true)).action).toBe("ready");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("génération trop lente : retour au bout du budget (récap sans lien), le travail continue dans after()", async () => {
    let finish: (r: GenerateResult) => void = () => {};
    const { run, tasks, alert } = setup({
      waitMs: 30,
      generate: () => new Promise<GenerateResult>((resolve) => (finish = resolve)),
    });
    const res = await run(sendMs);
    expect(res).toEqual({ action: "late", recapDate: DATE });
    expect(tasks).toHaveLength(1);
    expect(alert).not.toHaveBeenCalled();
    const pending = tasks[0]();
    finish(generated);
    await pending;
    expect(alert).toHaveBeenCalledTimes(1); // l'alerte part quand la génération s'achève
  });

  it("génération en échec : le récap n'est pas bloqué, l'alerte est signalée comme échec", async () => {
    const failed: GenerateResult = { action: "failed", recapDate: DATE, reason: "API KO" };
    const { run, alert } = setup({ generate: async () => failed });
    const res = await run(sendMs);
    expect(res).toMatchObject({ action: "ready", result: failed });
    expect(alert).toHaveBeenCalledWith(DATE, sendMs, { generationFailed: true });
  });

  it("ne laisse jamais remonter une exception (génération ou after)", async () => {
    const { run } = setup({ generate: async () => { throw new Error("boum"); } });
    expect(await run(sendMs)).toMatchObject({ action: "ready", result: { action: "failed", reason: "boum" } });
    const tasks: (() => Promise<void>)[] = [];
    const generate = vi.fn(async () => { throw new Error("boum"); });
    await ensureNightJournal(boundaryMs + 1, { deps: { schedule: (t) => tasks.push(t), generate: generate as never } });
    await expect(tasks[0]()).resolves.toBeUndefined();
  });

  it("suit RECAP_SEND_HOUR : la frontière pré-envoi / envoi est recapSendIso", async () => {
    const { run } = setup();
    expect((await run(sendMs - 1)).action).toBe("scheduled");
    expect((await run(sendMs)).action).toBe("ready");
  });
});
