import { describe, expect, it } from "vitest";
import { createUnsubscribeToken } from "@/lib/email/unsubscribe";
import { createAckToken, verifyAckToken } from "./ackToken";

describe("jeton d'accusé de réception", () => {
  const token = createAckToken("livraison-1", "secret");

  it("aller-retour", () => {
    expect(verifyAckToken(token, "secret")).toBe("livraison-1");
  });

  it("refuse un autre secret, un identifiant modifié ou une forme invalide", () => {
    expect(verifyAckToken(token, "autre")).toBeNull();
    expect(verifyAckToken(token.replace("livraison-1", "livraison-2"), "secret")).toBeNull();
    expect(verifyAckToken(`${token}.x`, "secret")).toBeNull();
    expect(verifyAckToken("", "secret")).toBeNull();
  });

  it("un jeton de désinscription ne vaut pas accusé", () => {
    const [userId, , signature] = createUnsubscribeToken("livraison-1", "news", "secret").split(".");
    expect(verifyAckToken(`${userId}.${signature}`, "secret")).toBeNull();
  });
});
