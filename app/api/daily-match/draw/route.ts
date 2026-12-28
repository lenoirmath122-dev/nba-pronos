import { randomBytes } from "node:crypto";
import { invalidateAllCommonData } from "@/lib/cache/commonData";
import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/sync/auth";
import { getServiceClient } from "@/lib/supabase/service";
import { fetchAndStoreDay } from "@/lib/nba/calendarStore";
import { normalizeMatchStatus } from "@/lib/nba/client";
import { dailyPublishAt, isDailyDayPublished, nyDayToSlot, parisDateKey } from "@/lib/dates/paris";
import {
  CRON_MIN_REMAINING,
  cronDrawDays,
  PickNotFoundError,
  daysBetween,
  parsePicks,
  runDailyDraw,
  validateManualRange,
  validateSelection,
} from "@/lib/dailyMatch/draw";
import { readActiveCompetitionRow } from "@/lib/competitions/readSettings";
import { resolveCompetitionSettings } from "@/lib/competitions/settings";

// Tirage automatique du Match du jour (PR 5), déclenché par les crons Vercel de
// vercel.json (Bearer CRON_SECRET, 5h et 7h UTC) ; le workflow GitHub
// daily-match-draw.yml reste en secours et en lancement manuel (SYNC_SECRET).
// - Sans paramètre : mode cron. Tire les jours à venir de la fenêtre
//   (cronDrawDays), et ne fait rien en dehors de la période de la compétition.
// - ?from=&to= : lot manuel. `override=1` ignore les bornes de la compétition
//   ET le contrôle « jour déjà publié » (test sur un jour courant). `dry_run=1`
//   simule sans écrire.
//   Affiche imposée (Christmas Cup) : `match=<id Highlightly>` (un seul jour,
//   from = to) ou `picks=2026-12-17:123,2026-12-18:456` ; un id absent du
//   calendrier du jour = erreur 400, jamais de tirage au sort de repli.
//   `all=1` (un seul jour) : retient TOUS les matchs du jour (25/12).
// Un code non 2xx déclenche l'issue d'alerte du workflow : on le renvoie quand
// le match d'aujourd'hui ou de demain manque après le tirage (calendrier
// Highlightly vide) ou qu'aucune compétition DAILY_MATCH n'est active.
export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }

  try {
    const params = new URL(request.url).searchParams;
    const dryRun = params.get("dry_run") === "1";
    const from = params.get("from");
    const to = params.get("to");
    const manual = from !== null || to !== null;
    const nowMs = Date.now();
    const todayParis = parisDateKey(nowMs);

    // Réglages de la compétition active ; hors DAILY_MATCH (ou aucune) : repli,
    // runDailyDraw refuse ensuite la compétition.
    const supabase = getServiceClient();
    const active = await readActiveCompetitionRow(supabase);
    const settings = resolveCompetitionSettings(active?.type === "DAILY_MATCH" ? active : null);

    let days: string[];
    let picks: Record<string, string> = {};
    let allDays: string[] = [];
    if (manual) {
      if (!from || !to) return NextResponse.json({ error: "from et to vont ensemble." }, { status: 400 });
      const errors = validateManualRange(from, to, {
        override: params.get("override") === "1",
        isPublished: (day) => isDailyDayPublished(day, nowMs, settings.publication),
        settings: settings.draw,
      });
      if (errors.length > 0) return NextResponse.json({ error: errors.join(" ") }, { status: 400 });
      days = daysBetween(from, to);

      const matchParam = params.get("match");
      const picksParam = params.get("picks");
      const all = params.get("all") === "1";
      if (matchParam !== null) {
        if (from !== to) return NextResponse.json({ error: "match=<id> exige from = to (un seul jour)." }, { status: 400 });
        if (!/^\d+$/.test(matchParam)) return NextResponse.json({ error: "match doit être un id Highlightly numérique." }, { status: 400 });
        picks[from] = matchParam;
      }
      if (picksParam !== null) {
        const parsed = parsePicks(picksParam);
        if (parsed.errors.length > 0) return NextResponse.json({ error: parsed.errors.join(" ") }, { status: 400 });
        picks = { ...picks, ...parsed.picks };
      }
      if (all) {
        if (from !== to) return NextResponse.json({ error: "all=1 exige from = to (un seul jour)." }, { status: 400 });
        allDays = [from];
      }
      const selectionErrors = validateSelection(days, picks, allDays);
      if (selectionErrors.length > 0) return NextResponse.json({ error: selectionErrors.join(" ") }, { status: 400 });
    } else {
      days = cronDrawDays(todayParis, settings.draw);
      if (days.length === 0) return NextResponse.json({ skipped: "hors période du Match du jour ou rien à tirer" });
    }

    const result = await runDailyDraw(
      {
        supabase,
        fetchDay: fetchAndStoreDay,
        isScheduled: (description) => {
          const normalized = normalizeMatchStatus(description);
          return normalized.recognized && normalized.status === "SCHEDULED";
        },
        toSlot: nyDayToSlot,
        publishAt: (day) => dailyPublishAt(day, settings.publication),
        log: (message) => console.log(`[daily-match-draw] ${message}`),
      },
      {
        days,
        dryRun,
        runSeed: randomBytes(16).toString("hex"),
        minRemaining: manual ? 20 : CRON_MIN_REMAINING,
        source: manual ? "manual" : "cron",
        picks,
        allDays,
      }
    );

    // Mode cron : le match d'aujourd'hui et de demain (s'ils sont dans la
    // fenêtre tirée) doivent exister, sinon l'alerte doit être visible. Pas
    // d'alerte plus tôt : un jour tiré en retard reste jouable tant qu'il n'a
    // pas commencé, et un jour sans match connu (Thanksgiving) alerterait
    // chaque run pendant toute la durée de sa fenêtre.
    if (!manual) {
      const done = new Set([...result.drawn, ...result.skipped]);
      const tomorrow = parisDateKey(nowMs + 24 * 60 * 60 * 1000);
      // Jours sans match NBA connu (24/12) : jamais d'alerte.
      const missing = days.filter((day) => day <= tomorrow && !done.has(day) && !settings.draw.offDays.includes(day));
      if (missing.length > 0) {
        return NextResponse.json(
          { error: `Aucun match tiré pour ${missing.join(", ")} (calendrier vide ou quota).`, ...result },
          { status: 500 }
        );
      }
    }
    if (!dryRun) invalidateAllCommonData();
    return NextResponse.json({ mode: manual ? "manual" : "cron", dryRun, days, ...result });
  } catch (error) {
    invalidateAllCommonData();
    const message = error instanceof Error ? error.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: error instanceof PickNotFoundError ? 400 : 500 });
  }
}

export const GET = handle;
export const POST = handle;
