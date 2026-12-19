import { describe, expect, it } from "vitest";
import { normalizeInternalUrl } from "@/lib/admin-notify";
import { BODY_MAX, TITLE_MAX } from "@/lib/admin-notify/config";
import { buildResendPrefill, canResendNotification, resendHref } from "./resend";

const ID = "11111111-1111-4111-8111-111111111111";
const OPT = "22222222-2222-4222-8222-222222222222";
const users = new Map([
  [ID, { pseudo: "Rillettes-49", popupMentionsOptOut: false }],
  [OPT, { pseudo: "Secret", popupMentionsOptOut: true }],
]);

describe("buildResendPrefill", () => {
  it("reprend le titre du push, le lien push et un corps détokenisé sans @", () => {
    const p = buildResendPrefill(`Nuit folle pour {{u:${ID}}}`, users);
    expect(p.title).toBe("Le Journal de la nuit");
    expect(p.url).toBe("/home?journal=push");
    expect(p.body).toBe("Nuit folle pour Rillettes-49");
    expect(p.body).not.toContain("@");
    expect(p.body).not.toContain("{{");
  });
  it("masque un joueur discret et ne laisse jamais d'uuid", () => {
    const p = buildResendPrefill(`{{u:${OPT}}} et ${ID} et {{u:33333333-3333-4333-8333-333333333333}}`, users);
    expect(p.body).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
    expect(p.body).not.toContain("Secret");
    expect(p.body).not.toContain("{{");
  });
  it("respecte les limites du composer et passe normalizeInternalUrl", () => {
    const p = buildResendPrefill("x".repeat(400), users);
    expect(p.body.length).toBeLessThanOrEqual(BODY_MAX);
    expect(p.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(normalizeInternalUrl(p.url, "https://example.com")).toBe(p.url);
  });
});

describe("canResendNotification", () => {
  const now = Date.parse("2026-12-19T10:00:00Z");
  it("seulement PUBLISHED non expirée", () => {
    expect(canResendNotification("PUBLISHED", null, now)).toBe(true);
    expect(canResendNotification("PUBLISHED", "2026-12-20T00:00:00Z", now)).toBe(true);
    expect(canResendNotification("PUBLISHED", "2026-12-19T09:00:00Z", now)).toBe(false);
    expect(canResendNotification("DRAFT", null, now)).toBe(false);
    expect(canResendNotification("ARCHIVED", null, now)).toBe(false);
  });
});

describe("resendHref", () => {
  it("pointe vers l'envoi admin", () => expect(resendHref(ID)).toBe(`/admin/notifications?journal=${ID}`));
});
