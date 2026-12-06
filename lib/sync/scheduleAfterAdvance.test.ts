import { describe, it, expect, vi, beforeEach } from "vitest";

const runScheduleSync = vi.fn();
vi.mock("@/lib/sync/runSchedule", () => ({ runScheduleSync: (...a: unknown[]) => runScheduleSync(...a) }));

import { syncScheduleAfterAdvance } from "./scheduleAfterAdvance";

beforeEach(() => runScheduleSync.mockReset());

describe("syncScheduleAfterAdvance", () => {
  it("ne relance rien si la série suivante n'est pas complète", async () => {
    await syncScheduleAfterAdvance(false, "qualification");
    expect(runScheduleSync).not.toHaveBeenCalled();
  });

  it("relance la synchro calendrier quand la série suivante vient d'être complétée", async () => {
    runScheduleSync.mockResolvedValue({ ok: true });
    await syncScheduleAfterAdvance(true, "qualification");
    expect(runScheduleSync).toHaveBeenCalledTimes(1);
    expect(runScheduleSync.mock.calls[0][1]).toBe("qualification");
  });
});
