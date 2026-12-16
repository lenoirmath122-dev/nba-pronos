// Règles des notifications admin : module PUR (ni base, ni environnement),
// partagé par les actions serveur, l'envoi (run.ts), le formulaire et les tests.

import { z } from "zod";
import type { EmailCategory } from "@/lib/email/preferences";
import { BODY_MAX, EMAIL_BODY_MAX, FRESH_DAYS, TITLE_MAX } from "./config";

export const KINDS = ["annonce", "relance", "important"] as const;
export type BroadcastKind = (typeof KINDS)[number];

export const CHANNELS = ["auto", "both", "email"] as const;
export type BroadcastChannels = (typeof CHANNELS)[number];

export const KIND_LABEL: Record<BroadcastKind, string> = {
  annonce: "Annonce",
  relance: "Relance",
  important: "Important (incident, compte)",
};

export const CHANNELS_LABEL: Record<BroadcastChannels, string> = {
  auto: "Automatique",
  both: "Push + e-mail",
  email: "E-mail seulement",
};

export const LINK_OPTIONS = [
  { label: "Jouer (/play)", url: "/play" },
  { label: "Classement", url: "/leaderboard" },
  { label: "Bracket de la compétition", url: "/play/bracket" },
  { label: "Règles", url: "/regles" },
  { label: "Accueil", url: "/home" },
  { label: "Réglages de notifications", url: "/profile/notifications" },
] as const;

export const targetSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("all") }),
  z.object({ type: z.literal("users"), ids: z.array(z.uuid()).min(1, "Choisis au moins un joueur.").max(500) }),
  z.object({ type: z.literal("competition"), ids: z.array(z.uuid()).length(1, "Choisis une compétition.") }),
  z.object({ type: z.literal("segment"), segment: z.literal("no_prediction_tonight") }),
]);
export type BroadcastTarget = z.infer<typeof targetSchema>;

/** Chemin interne uniquement (jamais de redirection ouverte). Une URL complète
 *  du site est ramenée à son chemin ; tout le reste est refusé (null). */
export function normalizeInternalUrl(input: string, siteOrigin: string): string | null {
  let value = input.trim();
  const origin = siteOrigin.replace(/\/$/, "");
  if (value === origin) return "/";
  if (value.startsWith(`${origin}/`)) value = value.slice(origin.length);
  // « //hote » et « /\hote » sont lus comme des URL externes par les navigateurs.
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  if (/[\s\u0000-\u001f]/.test(value) || value.length > 300) return null;
  return value;
}

export const broadcastContentSchema = z.object({
  kind: z.enum(KINDS),
  title: z.string().trim().min(1, "Titre manquant.").max(TITLE_MAX, `Titre : ${TITLE_MAX} caractères maximum.`),
  body: z.string().trim().min(1, "Texte manquant.").max(BODY_MAX, `Texte : ${BODY_MAX} caractères maximum.`),
  emailBody: z.string().trim().max(EMAIL_BODY_MAX, `Texte e-mail : ${EMAIL_BODY_MAX} caractères maximum.`),
  url: z.string().trim().min(1, "Lien manquant."),
});
export type BroadcastContent = z.infer<typeof broadcastContentSchema>;

export const broadcastFormSchema = broadcastContentSchema.extend({
  target: targetSchema,
  channels: z.enum(CHANNELS),
  /** Heure de Paris « YYYY-MM-DDTHH:mm », vide = envoi immédiat. */
  scheduledLocal: z.string().regex(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})?$/, "Date de programmation invalide."),
});
export type BroadcastForm = z.infer<typeof broadcastFormSchema>;

/** Catégorie de préférence e-mail du type ; null = passe outre (`important`). */
export function emailCategory(kind: BroadcastKind): Extract<EmailCategory, "news" | "reminders"> | null {
  if (kind === "annonce") return "news";
  if (kind === "relance") return "reminders";
  return null;
}

export type Recipient = {
  id: string;
  pseudo: string;
  notification_preference: string;
  email_news_enabled: boolean;
  email_reminders_enabled: boolean;
};

export type DeviceSubscription = {
  id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
  last_seen_at: string;
};

export function isFresh(subscription: { last_seen_at: string }, nowMs: number): boolean {
  const seen = Date.parse(subscription.last_seen_at);
  return Number.isFinite(seen) && nowMs - seen <= FRESH_DAYS * 24 * 60 * 60 * 1000;
}

export function emailAllowed(user: Recipient, kind: BroadcastKind): boolean {
  const category = emailCategory(kind);
  if (category === null) return true;
  return category === "news" ? user.email_news_enabled : user.email_reminders_enabled;
}

export type ChannelChoice = {
  /** Appareils frais à notifier (vide = pas de push). */
  push: DeviceSubscription[];
  email: boolean;
  /** L'e-mail était voulu mais le joueur l'a refusé. */
  optedOut: boolean;
};

export function pickChannel(
  user: Recipient,
  subscriptions: DeviceSubscription[],
  nowMs: number,
  kind: BroadcastKind,
  channels: BroadcastChannels
): ChannelChoice {
  const push =
    channels !== "email" && user.notification_preference === "PUSH" ? subscriptions.filter((s) => isFresh(s, nowMs)) : [];
  const wantsEmail = channels !== "auto" || push.length === 0;
  const allowed = emailAllowed(user, kind);
  return { push, email: wantsEmail && allowed, optedOut: wantsEmail && !allowed };
}

export type Audience = {
  /** Tous les joueurs ACTIVE. */
  activeIds: string[];
  competitionParticipantIds?: string[];
  segmentIds?: string[];
};

/** Destinataires d'une cible : toujours des joueurs ACTIVE, sans doublon. */
export function resolveRecipients(target: BroadcastTarget, audience: Audience): string[] {
  const active = new Set(audience.activeIds);
  const wanted =
    target.type === "all"
      ? audience.activeIds
      : target.type === "users"
        ? target.ids
        : target.type === "competition"
          ? (audience.competitionParticipantIds ?? [])
          : (audience.segmentIds ?? []);
  return [...new Set(wanted)].filter((id) => active.has(id));
}

/** Cibles et types qui demandent une seconde confirmation. */
export function needsDoubleConfirmation(target: BroadcastTarget, kind: BroadcastKind): boolean {
  return target.type === "all" || kind === "important";
}

export function buildPushPayload(content: Pick<BroadcastContent, "title" | "body" | "url">, ack?: string | null) {
  return { title: content.title, body: content.body, url: content.url, ...(ack ? { deliveryId: ack } : {}) };
}

export type PreviewCounts = {
  recipients: number;
  push: number;
  email: number;
  /** Aucun envoi : e-mails refusés et pas d'appareil. */
  optout: number;
  /** Aucun envoi : ni appareil, ni adresse e-mail. */
  unreachable: number;
};

/** Compteurs affichés avant confirmation. `hasAddress` : adresse e-mail connue. */
export function countChoices(choices: { choice: ChannelChoice; hasAddress: boolean }[]): PreviewCounts {
  const counts: PreviewCounts = { recipients: choices.length, push: 0, email: 0, optout: 0, unreachable: 0 };
  for (const { choice, hasAddress } of choices) {
    const hasPush = choice.push.length > 0;
    const hasEmail = choice.email && hasAddress;
    if (hasPush) counts.push += 1;
    if (hasEmail) counts.email += 1;
    if (!hasPush && !hasEmail) {
      if (choice.optedOut) counts.optout += 1;
      else counts.unreachable += 1;
    }
  }
  return counts;
}
