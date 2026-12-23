import "server-only";
import { createUnsubscribeToken, type UnsubscribeScope } from "./unsubscribe";
import { isTestEnv } from "@/lib/testEnv/config";
import { interceptEmail } from "@/lib/testEnv/mailbox";

// Envoi d'e-mails planifiés via l'API HTTP de Resend (1B). Le SMTP de Supabase
// Auth (modèles de validation / connexion) est configuré à part.
// Variables : RESEND_API_KEY, EMAIL_FROM (ex. « Panier Ballon <noreply@panierballon.fr> »),
// EMAIL_UNSUBSCRIBE_SECRET (signe les liens de désinscription), NEXT_PUBLIC_SITE_URL.
const RESEND_URL = "https://api.resend.com/emails";

export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://panierballon.fr").replace(/\/$/, "");
}

export function unsubscribeUrl(userId: string, scope: UnsubscribeScope): string {
  const token = createUnsubscribeToken(userId, scope, requiredEnv("EMAIL_UNSUBSCRIBE_SECRET"));
  return `${siteUrl()}/api/email/unsubscribe?token=${encodeURIComponent(token)}`;
}

// Retourne l'identifiant Resend du message. Lève en cas d'échec : l'appelant
// n'écrit `email_log` qu'après un envoi réussi, pour qu'un échec soit retenté.
export async function sendEmail(
  email: OutgoingEmail,
  // null pour la relance : compte en attente, aucune préférence à couper.
  unsubscribe: { userId: string; scope: UnsubscribeScope } | null,
  // Même clé = Resend n'envoie qu'une fois (24 h), même si la réponse s'est perdue.
  options: { idempotencyKey?: string } = {}
): Promise<string> {
  if (isTestEnv()) return interceptEmail(email);
  const link = unsubscribe ? unsubscribeUrl(unsubscribe.userId, unsubscribe.scope) : null;
  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredEnv("RESEND_API_KEY")}`,
      "Content-Type": "application/json",
      ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: requiredEnv("EMAIL_FROM"),
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(link
        ? { headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }
        : {}),
    }),
  });
  if (!response.ok) {
    throw new Error(`Resend ${response.status} : ${(await response.text()).slice(0, 200)}`);
  }
  const { id } = (await response.json()) as { id: string };
  return id;
}

export type BatchItem = {
  email: OutgoingEmail;
  unsubscribe: { userId: string; scope: UnsubscribeScope } | null;
};

/** Jusqu'à 100 e-mails en un appel (limite de débit Resend). Renvoie les index
 *  refusés ; lève si tout le lot échoue. */
export async function sendEmailBatch(items: BatchItem[]): Promise<number[]> {
  if (isTestEnv()) {
    for (const { email } of items) await interceptEmail(email);
    return [];
  }
  const response = await fetch(`${RESEND_URL}/batch`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredEnv("RESEND_API_KEY")}`,
      "Content-Type": "application/json",
      // Une adresse invalide ne doit pas faire échouer les 99 autres.
      "x-batch-validation": "permissive",
    },
    body: JSON.stringify(
      items.map(({ email, unsubscribe }) => {
        const link = unsubscribe ? unsubscribeUrl(unsubscribe.userId, unsubscribe.scope) : null;
        return {
          from: requiredEnv("EMAIL_FROM"),
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
          ...(link
            ? { headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }
            : {}),
        };
      })
    ),
  });
  if (!response.ok) {
    throw new Error(`Resend ${response.status} : ${(await response.text()).slice(0, 200)}`);
  }
  const { errors } = (await response.json()) as { errors?: { index: number }[] };
  return (errors ?? []).map((e) => e.index);
}
