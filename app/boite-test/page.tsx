import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { isTestEnv } from "@/lib/testEnv/config";
import { listInterceptedMails } from "@/lib/testEnv/mailbox";

export const metadata: Metadata = { title: "Boîte de réception", robots: { index: false, follow: false } };

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Paris" });

// Page propre à la version de test (404 ailleurs) : les e-mails interceptés.
export default async function TestMailboxPage({ searchParams }: { searchParams: Promise<{ adresse?: string }> }) {
  if (!isTestEnv()) notFound();
  await connection();
  const adresse = (await searchParams).adresse?.trim() || null;
  const mails = await listInterceptedMails(adresse);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">Boîte de réception</h1>
      <p className="text-sm">Les e-mails envoyés par le site arrivent ici, jamais dans une vraie boîte.</p>
      <form className="flex gap-2" action="/boite-test">
        <input
          type="email"
          name="adresse"
          defaultValue={adresse ?? ""}
          placeholder="Filtrer par adresse e-mail"
          aria-label="Adresse e-mail"
          className="min-w-0 flex-1 rounded border px-3 py-2"
        />
        <button className="rounded border px-3 py-2">Filtrer</button>
      </form>
      {mails.length === 0 && <p>Aucun e-mail pour le moment. Recharge la page dans quelques secondes.</p>}
      {mails.map((mail) => (
        <article key={mail.id} className="flex flex-col gap-2 rounded border p-4">
          <h2 className="font-semibold">{mail.subject}</h2>
          <p className="text-sm">
            À : {mail.recipient} · {dateFormat.format(new Date(mail.created_at))}
          </p>
          <p className="whitespace-pre-wrap break-words text-sm">{mail.body}</p>
          {mail.code && <p>Code : <strong>{mail.code}</strong></p>}
          {mail.link && (
            <a href={mail.link} className="self-start rounded border px-3 py-2 font-semibold underline">
              Ouvrir le lien de l&apos;e-mail
            </a>
          )}
        </article>
      ))}
    </main>
  );
}
