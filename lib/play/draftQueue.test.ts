import { describe, expect, it, vi } from "vitest";
import { createDraftQueue, type DraftValue } from "./draftQueue";

const EMPTY = { winner: null, margin: null };
const ok = { success: true } as const;

function deferredSave() {
  const calls: { value: DraftValue; resolve: (r: typeof ok | { success: false; error: string }) => void }[] = [];
  const save = (value: DraftValue) =>
    new Promise<typeof ok | { success: false; error: string }>((resolve) => calls.push({ value, resolve }));
  return { calls, save };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("file du brouillon automatique", () => {
  it("rien de changé : aucune écriture", async () => {
    const save = vi.fn();
    const queue = createDraftQueue({ initial: EMPTY, save, onStatus: () => {} });
    expect(await queue.flush()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("une écriture à la fois, la dernière valeur gagne", async () => {
    const { calls, save } = deferredSave();
    const statuses: string[] = [];
    const queue = createDraftQueue({ initial: EMPTY, save, onStatus: (s) => statuses.push(s) });
    queue.set({ winner: "a", margin: null });
    const first = queue.flush();
    queue.set({ winner: "a", margin: 3 });
    queue.set({ winner: "a", margin: 7 });
    const second = queue.flush();
    expect(calls).toHaveLength(1);
    calls[0].resolve(ok);
    await tick();
    expect(calls).toHaveLength(2);
    expect(calls[1].value).toEqual({ winner: "a", margin: 7 });
    expect(queue.isDirty()).toBe(true);
    calls[1].resolve(ok);
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(queue.isDirty()).toBe(false);
    expect(statuses.at(-1)).toBe("saved");
    expect(calls).toHaveLength(2);
  });

  it("échec : erreur signalée, reste à enregistrer, un nouvel essai réussit", async () => {
    const save = vi.fn().mockResolvedValueOnce({ success: false, error: "Verrouillé" }).mockResolvedValue(ok);
    const onStatus = vi.fn();
    const queue = createDraftQueue({ initial: EMPTY, save, onStatus });
    queue.set({ winner: "a", margin: 2 });
    expect(await queue.flush()).toBe(false);
    expect(onStatus).toHaveBeenLastCalledWith("error", "Verrouillé");
    expect(queue.isDirty()).toBe(true);
    expect(await queue.flush()).toBe(true);
  });

  it("échec d'une valeur déjà remplacée : la nouvelle est envoyée", async () => {
    const { calls, save } = deferredSave();
    const queue = createDraftQueue({ initial: EMPTY, save, onStatus: () => {} });
    queue.set({ winner: "a", margin: 2 });
    const done = queue.flush();
    queue.set({ winner: "b", margin: 2 });
    calls[0].resolve({ success: false, error: "x" });
    await tick();
    calls[1].resolve(ok);
    expect(await done).toBe(true);
  });
});
