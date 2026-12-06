import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/sync/auth";
import { runScheduleSync } from "@/lib/sync/runSchedule";
import { resolveReferenceDate } from "@/lib/sync/devDateOverride";
import { toClientError } from "@/lib/actions/errors";

// SPEC_TECHNIQUE_SYNCHRO_V0.1 §6 : runtime Node, service_role. Déclenchée par
// les crons Vercel (Bearer CRON_SECRET, plusieurs fois par jour : le cron GitHub
// quotidien arrivait avec des heures de retard), par GitHub Actions et à la main
// (Bearer SYNC_SECRET). `?date=YYYY-MM-DD` : override DEV/TEST UNIQUEMENT
// (lib/sync/devDateOverride.ts) — jamais envoyé par un planificateur.
export const runtime = "nodejs";

async function handle(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }

  const dateParam = new URL(request.url).searchParams.get("date");
  const outcome = await runScheduleSync(resolveReferenceDate(dateParam));
  if (outcome.ok) return NextResponse.json(outcome.result);
  // Détail complet déjà conservé dans sync_logs (admin-only) — la réponse HTTP,
  // elle, reste générique (audit sécurité, finding 13).
  return NextResponse.json({ error: toClientError("sync/schedule", { message: outcome.message }) }, { status: 502 });
}

export const GET = handle;
export const POST = handle;
