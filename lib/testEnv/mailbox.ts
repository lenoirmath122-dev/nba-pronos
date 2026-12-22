import "server-only";
import { getServiceClient } from "@/lib/supabase/service";

// Boîte de réception de la version de test : aucun e-mail ne part, tout est
// écrit dans test_env.mailbox (les e-mails de connexion y arrivent par le
// crochet « Send Email » de Supabase Auth, voir scripts/test-env/setup.sql).

export type InterceptedMail = {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  link: string | null;
  code: string | null;
  created_at: string;
};

export async function interceptEmail(mail: { to: string; subject: string; text: string }): Promise<string> {
  const { data, error } = await getServiceClient()
    .schema("test_env")
    .from("mailbox")
    .insert({ recipient: mail.to, subject: mail.subject, body: mail.text })
    .select("id")
    .single<{ id: string }>();
  if (error) throw new Error(`Boîte de test : ${error.message}`);
  return data.id;
}

export async function listInterceptedMails(recipient: string | null): Promise<InterceptedMail[]> {
  let query = getServiceClient()
    .schema("test_env")
    .from("mailbox")
    .select("id, recipient, subject, body, link, code, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (recipient) query = query.eq("recipient", recipient.toLowerCase());
  const { data, error } = await query;
  if (error) throw new Error(`Boîte de test : ${error.message}`);
  return (data ?? []) as InterceptedMail[];
}
