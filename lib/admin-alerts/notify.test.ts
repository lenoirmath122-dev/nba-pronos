import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeClient, type Call, type Reply } from "@/lib/weeklyPopup/testSupabase";

let handler: (call: Call) => Reply = () => ({ data: [] });
let calls: Call[] = [];
const send = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({
  getServiceClient: () => {
    const fake = fakeClient((call) => handler(call));
    calls = fake.calls;
    return fake.client;
  },
}));
vi.mock("@/lib/push/admins", () => ({ sendPushToAdmins: (...args: unknown[]) => send(...args) }));

import { notifyPendingResolution } from "./notify";

/** Un pari non calculable sur un match terminé ; `last` = dernier total notifié. */
function scenario(last: number) {
  handler = (call) => {
    if (call.table === "competitions") return { data: { id: "c1" } };
    if (call.table === "bets") return { data: [{ scope: "MATCH", series_id: "s1", match_id: "m1", is_calculable: false }] };
    if (call.table === "matches") return { data: [{ id: "m1" }] };
    return { data: { value: last } };
  };
}

const stored = () => calls.find((c) => c.table === "admin_alert_state" && c.op === "upsert");

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ ok: true });
});

describe("notifyPendingResolution", () => {
  it("prévient et mémorise quand le total augmente", async () => {
    scenario(0);
    await notifyPendingResolution();
    expect(send).toHaveBeenCalledOnce();
    expect(stored()).toBeDefined();
  });

  it("push non parti : total non mémorisé, retenté ensuite", async () => {
    scenario(0);
    send.mockResolvedValue({ ok: false });
    await notifyPendingResolution();
    expect(stored()).toBeUndefined();
  });

  it("total en baisse : mémorisé sans push", async () => {
    scenario(4);
    await notifyPendingResolution();
    expect(send).not.toHaveBeenCalled();
    expect(stored()).toBeDefined();
  });
});
