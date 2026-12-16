import { createHmac, timingSafeEqual } from "node:crypto";

// Jeton d'accusé de réception d'un push (même principe que
// lib/email/unsubscribe.ts) : `<deliveryId>.<signature>`. Le préfixe
// « push-ack » sépare ce domaine des jetons de désinscription.

function sign(deliveryId: string, secret: string): string {
  return createHmac("sha256", secret).update(`push-ack:${deliveryId}`).digest("base64url");
}

export function createAckToken(deliveryId: string, secret: string): string {
  return `${deliveryId}.${sign(deliveryId, secret)}`;
}

export function verifyAckToken(token: string, secret: string): string | null {
  const [deliveryId, signature, ...rest] = token.split(".");
  if (!deliveryId || !signature || rest.length > 0) return null;
  const expected = Buffer.from(sign(deliveryId, secret));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  return deliveryId;
}
