import { describe, expect, it } from "vitest";
import { announcementsSchema, checkAnnouncements, defaultAnnouncements, type Announcements } from "./content";
import { resolveAnnouncementPopup } from "./popup";

const NOW = Date.parse("2027-01-05T12:00:00Z");

function on(patch: Partial<Announcements["popup"]> = {}): Announcements["popup"] {
  return { ...defaultAnnouncements("NBA_CUP", "Cup").popup, enabled: true, ...patch };
}

function show(overrides: Partial<Parameters<typeof resolveAnnouncementPopup>[0]> = {}) {
  return resolveAnnouncementPopup({
    competition: { id: "c1", type: "DAILY_MATCH", endsOn: "2027-01-20" },
    popup: on({ href: "/play" }),
    bracketDeadline: null,
    filled: 0,
    total: 0,
    nowMs: NOW,
    ...overrides,
  });
}

describe("textes préremplis", () => {
  it.each(["DAILY_MATCH", "NBA_CUP", "PLAYOFFS"] as const)("%s : valides et désactivés", (type) => {
    const value = defaultAnnouncements(type, "Ma compétition");
    expect(announcementsSchema.safeParse(value).success).toBe(true);
    expect(value.popup.enabled).toBe(false);
    expect(value.launch.enabled).toBe(false);
    expect(value.popup.href).toBe(type === "DAILY_MATCH" ? "/play" : "/play/bracket");
  });

  it("refuse un lien externe et un titre sur plusieurs lignes", () => {
    const value = defaultAnnouncements("DAILY_MATCH", "X");
    expect(announcementsSchema.safeParse({ ...value, popup: { ...value.popup, href: "https://x.fr" } }).success).toBe(false);
    expect(announcementsSchema.safeParse({ ...value, launch: { ...value.launch, title: "a\nb" } }).success).toBe(false);
  });
});

describe("contrôles", () => {
  const value = defaultAnnouncements("DAILY_MATCH", "X");

  it("message activé : date obligatoire et pas dans le passé", () => {
    const launch = { ...value.launch, enabled: true };
    expect(checkAnnouncements({ ...value, launch }, "2027-01-05").blocking).toHaveLength(1);
    expect(checkAnnouncements({ ...value, launch: { ...launch, date: "2027-01-04" } }, "2027-01-05").blocking[0]).toContain("passée");
    expect(checkAnnouncements({ ...value, launch: { ...launch, date: "2027-01-06" } }, "2027-01-05").blocking).toEqual([]);
  });

  it("date du jour refusée après le dernier passage", () => {
    const launch = { ...value.launch, enabled: true, date: "2027-01-05" };
    const at = (iso: string) => checkAnnouncements({ ...value, launch }, "2027-01-05", Date.parse(iso)).blocking;
    expect(at("2027-01-05T07:00:00Z")).toEqual([]);
    expect(at("2027-01-05T09:00:00Z")[0]).toContain("passé");
  });

  it("aucune annonce : simple avertissement", () => {
    expect(checkAnnouncements(null, "2027-01-05")).toEqual({ blocking: [], warnings: ["Ni popup ni message de lancement."] });
  });
});

describe("popup", () => {
  it("affichée pendant la période, sinon non", () => {
    expect(show()?.audience).toBe("user");
    expect(show({ filled: null })?.audience).toBe("guest");
    expect(show({ popup: on({ startsOn: "2027-01-06" }) })).toBeNull();
    expect(show({ popup: on({ endsOn: "2027-01-04" }) })).toBeNull();
    expect(show({ popup: on({ endsOn: "2027-01-05" }) })).not.toBeNull();
    expect(show({ competition: { id: "c1", type: "DAILY_MATCH", endsOn: "2027-01-04" } })).toBeNull();
    expect(show({ popup: { ...on(), enabled: false } })).toBeNull();
    expect(show({ popup: undefined })).toBeNull();
  });

  it("bracket : s'arrête à l'échéance ou quand il est complet", () => {
    const cup = { competition: { id: "c1", type: "NBA_CUP" as const, endsOn: null }, popup: on(), total: 7 };
    expect(show({ ...cup, bracketDeadline: "2027-01-06T00:00:00Z" })?.deadline).toBe("2027-01-06T00:00:00Z");
    expect(show({ ...cup, bracketDeadline: "2027-01-05T11:00:00Z" })).toBeNull();
    expect(show({ ...cup, bracketDeadline: "2027-01-06T00:00:00Z", filled: 7 })).toBeNull();
  });
});
