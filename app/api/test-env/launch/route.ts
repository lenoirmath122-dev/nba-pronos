import { NextResponse } from "next/server";
import { requireAdmin, isFailure } from "@/lib/admin/requireAdmin";
import { readAnnouncements } from "@/lib/announcements/content";
import { parisLocalToUtcIso } from "@/lib/dates/paris";
import { runLaunchReminder } from "@/lib/reminders/launchReminder";
import { getServiceClient } from "@/lib/supabase/service";
import { isTestEnv } from "@/lib/testEnv/config";

// Version de test seulement : les tâches planifiées y sont fermées. L'admin
// déclenche ici l'envoi du lancement, comme s'il était 9h15 le jour réglé. Les
// e-mails vont dans la boîte de test, aucun push ne part.
export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  if (!isTestEnv()) return new NextResponse(null, { status: 404 });
  if (isFailure(await requireAdmin())) return new NextResponse(null, { status: 403 });
  const client = getServiceClient();
  const { data: competition } = await client.from("competitions").select("id").eq("status", "ACTIVE").maybeSingle();
  const { data: row } = competition
    ? await client.from("competition_announcements").select("content").eq("competition_id", competition.id).maybeSingle()
    : { data: null };
  const date = readAnnouncements(row?.content)?.launch.date;
  const now = date ? Date.parse(parisLocalToUtcIso(`${date}T09:15`)) : Date.now();
  return NextResponse.json(await runLaunchReminder(now));
}
