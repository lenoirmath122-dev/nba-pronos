import { describe, expect, it } from "vitest";
import { fakeClient, hasFilter } from "@/lib/weeklyPopup/testSupabase";
import { hasActivePush, reminderCoveredByPush, resultCoveredByPush } from "./channel";

describe("hasActivePush", () => {
  function client(prefs: string[], subs: string[]) {
    return fakeClient((call) => {
      if (call.table === "users") return { data: prefs.map((id) => ({ id })) };
      if (call.table === "push_subscriptions") return { data: subs.map((user_id) => ({ user_id })) };
      return { data: null };
    });
  }

  it("exige la préférence PUSH ET un abonnement", async () => {
    const { client: c, calls } = client(["a", "b"], ["b", "c"]);
    const active = await hasActivePush(c, ["a", "b", "c", "d"]);
    expect([...active]).toEqual(["b"]);
    expect(hasFilter(calls.find((x) => x.table === "users")!, "eq", "notification_preference", "PUSH")).toBe(true);
  });

  it("aucun joueur : aucune requête", async () => {
    const { client: c, calls } = client([], []);
    expect((await hasActivePush(c, [])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });
});

describe("couverture par le push", () => {
  it("résultat : couvert seulement si le récap du matin est activé", () => {
    expect(resultCoveredByPush({ activePush: true, recapEnabled: true })).toBe(true);
    expect(resultCoveredByPush({ activePush: true, recapEnabled: false })).toBe(false);
    expect(resultCoveredByPush({ activePush: false, recapEnabled: true })).toBe(false);
  });
  it("rappel : couvert dès que le push est actif", () => {
    expect(reminderCoveredByPush({ activePush: true })).toBe(true);
    expect(reminderCoveredByPush({ activePush: false })).toBe(false);
  });
});
