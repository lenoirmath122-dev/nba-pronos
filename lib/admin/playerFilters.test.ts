import { describe, expect, it } from "vitest";
import { filterPlayers, isActivated, matchesFilter, type FilterablePlayer } from "./playerFilters";

const NOW = Date.parse("2026-12-20T12:00:00Z");

function player(over: Partial<FilterablePlayer>): FilterablePlayer {
  return {
    pseudo: "lea",
    email: "lea@example.test",
    role: "PLAYER",
    status: "ACTIVE",
    isTest: false,
    createdAt: "2026-12-01T12:00:00Z",
    lastSeenAt: null,
    tutorialSeenAt: null,
    lastPronoAt: null,
    pronoCount: 0,
    betCount: 0,
    pushDevices: 0,
    onNextMatch: false,
    ...over,
  };
}

const base = { query: "", filters: [], showTest: false, sort: "signup" as const, nowMs: NOW };

describe("playerFilters", () => {
  it("masque les comptes de test par défaut", () => {
    const list = [player({}), player({ pseudo: "test", isTest: true })];
    expect(filterPlayers(list, base).map((p) => p.pseudo)).toEqual(["lea"]);
    expect(filterPlayers(list, { ...base, showTest: true })).toHaveLength(2);
  });

  it("cherche dans le pseudo et l'e-mail", () => {
    const list = [player({}), player({ pseudo: "Max", email: "m@example.test" })];
    expect(filterPlayers(list, { ...base, query: "MAX" }).map((p) => p.pseudo)).toEqual(["Max"]);
    expect(filterPlayers(list, { ...base, query: "lea@" }).map((p) => p.pseudo)).toEqual(["lea"]);
  });

  it("cumule les filtres et écarte les admins", () => {
    const list = [player({}), player({ pseudo: "boss", role: "ADMIN" }), player({ pseudo: "ok", pushDevices: 1 })];
    expect(filterPlayers(list, { ...base, filters: ["noPush", "neverOpened"] }).map((p) => p.pseudo)).toEqual(["lea"]);
  });

  it("trie par inscription récente ou par pseudo", () => {
    const list = [player({ pseudo: "ana" }), player({ pseudo: "zoe", createdAt: "2026-12-19T00:00:00Z" })];
    expect(filterPlayers(list, base).map((p) => p.pseudo)).toEqual(["zoe", "ana"]);
    expect(filterPlayers(list, { ...base, sort: "pseudo" }).map((p) => p.pseudo)).toEqual(["ana", "zoe"]);
  });

  it("inactif : ni ouverture ni prono depuis 7 jours", () => {
    expect(matchesFilter(player({}), "inactive7d", NOW)).toBe(true);
    expect(matchesFilter(player({ lastSeenAt: "2026-12-19T00:00:00Z" }), "inactive7d", NOW)).toBe(false);
  });

  it("activé : notifs et appli ouverte", () => {
    expect(isActivated(player({ pushDevices: 1 }))).toBe(false);
    expect(isActivated(player({ pushDevices: 1, tutorialSeenAt: "2026-12-02T00:00:00Z" }))).toBe(true);
  });
});
