import { describe, expect, it, vi } from "vitest";
import { fakeClient, hasFilter, type Call } from "@/lib/weeklyPopup/testSupabase";

vi.mock("server-only", () => ({}));

const { getInvitedLeagueName } = await import("./invitedLeague");

const db = (secret: unknown, league: unknown) =>
  fakeClient((call: Call) => ({ data: call.table === "league_secrets" ? secret : league }));

describe("getInvitedLeagueName", () => {
  it("ne lit que le nom d'une ligue ouverte, code insensible à la casse", async () => {
    const { client, calls } = db({ league_id: "1" }, { name: "Les potes" });
    expect(await getInvitedLeagueName(" abcd1234 ", client)).toBe("Les potes");
    expect(hasFilter(calls[0], "eq", "code", "ABCD1234")).toBe(true);
    expect(calls[1].cols).toBe("name");
    expect(hasFilter(calls[1], "is", "closed_at", null)).toBe(true);
  });

  it("code inconnu, ligue fermée ou code mal formé : null", async () => {
    expect(await getInvitedLeagueName("ABCD1234", db(null, null).client)).toBeNull();
    expect(await getInvitedLeagueName("ABCD1234", db({ league_id: "1" }, null).client)).toBeNull();
    const { client, calls } = db({ league_id: "1" }, { name: "x" });
    expect(await getInvitedLeagueName("%_", client)).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
