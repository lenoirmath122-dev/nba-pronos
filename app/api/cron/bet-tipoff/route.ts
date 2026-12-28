import { NextResponse } from "next/server";
import { finalizeDueBetProbas } from "@/lib/ai/finalizeBetProbas";
import { isAuthorizedCronRequest } from "@/lib/sync/auth";

// Rattrapage du recalcul au coup d'envoi (cron Vercel horaire pendant les soirées
// NBA, voir vercel.json) : paris dont le match a commencé et dont la proba est
// encore provisoire, parce que le service de stats ne répondait pas ou que le
// passage EN COURS a été manqué. Ne fait rien quand tout est à jour.
export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  try {
    const { due, calculations, finalized, failed, postponed } = await finalizeDueBetProbas();
    return NextResponse.json({ due, calculations, finalized: finalized.length, failed: failed.length, postponed: postponed.length });
  } catch (error) {
    console.error("bet-tipoff :", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Recalcul du coup d'envoi en échec." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
