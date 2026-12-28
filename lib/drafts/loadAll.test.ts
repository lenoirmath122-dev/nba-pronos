import { describe, expect, it, vi } from "vitest";
import { loadAllDays } from "./loadAll";
import { emptyPayload, type DraftPayload } from "./schema";

const DAYS = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);

/** Serveur simulé : garde les jours chargés, s'arrête après `limit` jours. */
function server(limit = Infinity) {
  let payload: DraftPayload = emptyPayload("2026-12-28");
  return vi.fn(async (days: string[]) => {
    const room = Math.max(0, limit - Object.keys(payload.calendarDays).length);
    const loaded = Object.fromEntries(days.slice(0, room).map((day) => [day, []]));
    payload = { ...payload, calendarDays: { ...payload.calendarDays, ...loaded } };
    return { success: true as const, payload, message: "ok" };
  });
}

describe("loadAllDays", () => {
  it("charge un mois entier en un seul appel, par lots de 7", async () => {
    const load = server();
    const onBatch = vi.fn();
    await loadAllDays(DAYS, 7, load, onBatch);
    expect(load.mock.calls.map(([days]) => days.length)).toEqual([7, 7, 7, 7, 3]);
    expect(load.mock.calls.flatMap(([days]) => days)).toEqual(DAYS);
    expect(onBatch).toHaveBeenLastCalledWith(expect.anything(), { done: 31, total: 31 });
  });

  it("s'arrête quand le serveur interrompt un lot (quota)", async () => {
    const load = server(10);
    const onBatch = vi.fn();
    await loadAllDays(DAYS, 7, load, onBatch);
    expect(load).toHaveBeenCalledTimes(2);
    expect(onBatch).toHaveBeenLastCalledWith(expect.anything(), { done: 10, total: 31 });
  });

  it("s'arrête à la première erreur", async () => {
    const load = vi.fn(async () => ({ success: false as const, error: "non" }));
    const onBatch = vi.fn();
    await loadAllDays(DAYS, 7, load, onBatch);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onBatch).toHaveBeenCalledWith({ success: false, error: "non" }, { done: 0, total: 31 });
  });
});
