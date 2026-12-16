import { NextResponse } from "next/server";
import { runDueBroadcasts, runEmailFallback } from "@/lib/admin-notify/run";
import { getServiceClient } from "@/lib/supabase/service";
import { isAuthorizedCronRequest } from "@/lib/sync/auth";

// Envois admin programmés (±15 min), reprise des envois interrompus et
// rattrapage e-mail des push sans accusé. Appelée toutes les 15 min par
// .github/workflows/admin-broadcasts.yml. Bearer SYNC_SECRET ou CRON_SECRET.
export const runtime = "nodejs";
export const maxDuration = 300;

async function handle(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  try {
    const deps = { client: getServiceClient() };
    const broadcasts = await runDueBroadcasts(deps);
    const fallback = await runEmailFallback(deps);
    return NextResponse.json({ ...broadcasts, fallback }, { status: broadcasts.failed > 0 ? 500 : 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("admin-broadcasts :", message);
    return NextResponse.json({ error: "Envois admin en échec." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
