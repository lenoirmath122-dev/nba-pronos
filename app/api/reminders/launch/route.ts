import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/sync/auth";
import { runLaunchReminder } from "@/lib/reminders/launchReminder";

// Message de lancement de la compétition active, au jour réglé dans l'admin :
// envoi unique, push sinon e-mail. Crons Vercel chaque jour à 9h00 puis 9h15
// (rattrapage des échecs ; le journal dédoublonne). Sans message réglé pour ce
// jour, entre 9h et 12h (Paris), la route ne fait rien.
// `dry_run=1` : compte les destinataires, sans envoyer ni journaliser.
// Garde d'authentification : Bearer SYNC_SECRET ou CRON_SECRET.
export const runtime = "nodejs";
export const maxDuration = 300;

async function handle(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }

  try {
    const dryRun = new URL(request.url).searchParams.get("dry_run") === "1";
    const result = await runLaunchReminder(Date.now(), { dryRun });
    return NextResponse.json(result, { status: result.failed > 0 ? 500 : 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
