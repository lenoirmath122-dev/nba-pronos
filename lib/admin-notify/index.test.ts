import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SW_VERSION } from "./config";
import {
  broadcastFormSchema,
  buildPushPayload,
  countChoices,
  emailCategory,
  isFresh,
  needsDoubleConfirmation,
  normalizeInternalUrl,
  pickChannel,
  resolveRecipients,
  type DeviceSubscription,
  type Recipient,
} from "./index";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const user = (over: Partial<Recipient> = {}): Recipient => ({
  id: "u1",
  pseudo: "Alex",
  notification_preference: "PUSH",
  email_news_enabled: false,
  email_reminders_enabled: true,
  ...over,
});
const sub = (ageDays: number, id = "s1"): DeviceSubscription => ({
  id,
  endpoint: "https://push.example/x",
  p256dh_key: "k",
  auth_key: "a",
  last_seen_at: new Date(NOW - ageDays * DAY).toISOString(),
});

describe("fraîcheur", () => {
  it("30 jours inclus, au-delà périmé", () => {
    expect(isFresh(sub(30), NOW)).toBe(true);
    expect(isFresh(sub(30.01), NOW)).toBe(false);
    expect(isFresh({ last_seen_at: "n'importe quoi" }, NOW)).toBe(false);
  });
});

describe("pickChannel", () => {
  it("auto : push seul si un appareil est frais, sans les périmés", () => {
    const choice = pickChannel(user(), [sub(1, "frais"), sub(90, "vieux")], NOW, "relance", "auto");
    expect(choice.push.map((s) => s.id)).toEqual(["frais"]);
    expect(choice.email).toBe(false);
  });

  it("auto : e-mail quand tous les appareils sont périmés ou le push coupé", () => {
    expect(pickChannel(user(), [sub(45)], NOW, "relance", "auto")).toMatchObject({ push: [], email: true });
    expect(pickChannel(user({ notification_preference: "NONE" }), [sub(1)], NOW, "relance", "auto")).toMatchObject({
      push: [],
      email: true,
    });
  });

  it("les préférences e-mail sont respectées selon le type, même en « both » ou « email »", () => {
    expect(pickChannel(user(), [], NOW, "annonce", "auto")).toMatchObject({ email: false, optedOut: true });
    expect(pickChannel(user({ email_news_enabled: true }), [], NOW, "annonce", "auto").email).toBe(true);
    const off = user({ email_reminders_enabled: false });
    expect(pickChannel(off, [sub(1)], NOW, "relance", "both")).toMatchObject({ email: false, optedOut: true });
    expect(pickChannel(off, [], NOW, "relance", "email")).toMatchObject({ email: false, optedOut: true });
  });

  it("important passe outre les désinscriptions", () => {
    const off = user({ email_news_enabled: false, email_reminders_enabled: false });
    expect(pickChannel(off, [], NOW, "important", "auto").email).toBe(true);
    expect(emailCategory("important")).toBeNull();
    expect(emailCategory("annonce")).toBe("news");
    expect(emailCategory("relance")).toBe("reminders");
  });

  it("both : les deux ; email : jamais de push", () => {
    const both = pickChannel(user(), [sub(1)], NOW, "relance", "both");
    expect(both.push).toHaveLength(1);
    expect(both.email).toBe(true);
    expect(pickChannel(user(), [sub(1)], NOW, "relance", "email").push).toEqual([]);
  });
});

describe("resolveRecipients", () => {
  const audience = { activeIds: ["a", "b", "c"], competitionParticipantIds: ["b", "b", "banni"], segmentIds: ["c"] };
  it("ne vise que des joueurs actifs, sans doublon", () => {
    expect(resolveRecipients({ type: "all" }, audience)).toEqual(["a", "b", "c"]);
    expect(resolveRecipients({ type: "users", ids: ["a", "a", "banni"] }, audience)).toEqual(["a"]);
    expect(resolveRecipients({ type: "competition", ids: ["x"] }, audience)).toEqual(["b"]);
    expect(resolveRecipients({ type: "segment", segment: "no_prediction_tonight" }, audience)).toEqual(["c"]);
  });
});

describe("lien interne", () => {
  const origin = "https://panierballon.fr";
  it("accepte un chemin et ramène une URL du site à son chemin", () => {
    expect(normalizeInternalUrl(" /play?tab=1 ", origin)).toBe("/play?tab=1");
    expect(normalizeInternalUrl("https://panierballon.fr/regles", origin)).toBe("/regles");
    expect(normalizeInternalUrl("https://panierballon.fr", origin)).toBe("/");
  });
  it.each(["https://mal.example/x", "//mal.example", "/\\mal.example", "javascript:alert(1)", "play", "/a b", "https://panierballon.fr.mal.example/"])(
    "refuse %s",
    (value) => expect(normalizeInternalUrl(value, origin)).toBeNull()
  );
});

describe("formulaire et contenu", () => {
  const valid = {
    kind: "annonce",
    title: "Titre",
    body: "Texte",
    emailBody: "",
    url: "/play",
    target: { type: "all" },
    channels: "auto",
    scheduledLocal: "",
  };
  it("accepte un formulaire complet et refuse les cibles vides", () => {
    expect(broadcastFormSchema.safeParse(valid).success).toBe(true);
    expect(broadcastFormSchema.safeParse({ ...valid, target: { type: "users", ids: [] } }).success).toBe(false);
    expect(broadcastFormSchema.safeParse({ ...valid, title: "x".repeat(61) }).success).toBe(false);
  });

  it("seconde confirmation pour « tous » et « important »", () => {
    expect(needsDoubleConfirmation({ type: "all" }, "annonce")).toBe(true);
    expect(needsDoubleConfirmation({ type: "users", ids: ["a"] }, "important")).toBe(true);
    expect(needsDoubleConfirmation({ type: "users", ids: ["a"] }, "relance")).toBe(false);
  });

  it("le jeton d'accusé n'est ajouté au push que s'il existe", () => {
    const content = { title: "T", body: "B", url: "/play" };
    expect(buildPushPayload(content, "jeton")).toEqual({ ...content, deliveryId: "jeton" });
    expect(buildPushPayload(content, null)).toEqual(content);
  });

  it("compte les envois, les désinscrits et les injoignables", () => {
    expect(
      countChoices([
        { choice: { push: [sub(1)], email: false, optedOut: false }, hasAddress: false },
        { choice: { push: [], email: true, optedOut: false }, hasAddress: true },
        { choice: { push: [], email: false, optedOut: true }, hasAddress: false },
        { choice: { push: [], email: true, optedOut: false }, hasAddress: false },
      ])
    ).toEqual({ recipients: 4, push: 1, email: 1, optout: 1, unreachable: 1 });
  });

  it("sw.js annonce la même version que l'application", () => {
    const worker = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
    expect(worker).toContain(`const SW_VERSION = "${SW_VERSION}";`);
  });
});
