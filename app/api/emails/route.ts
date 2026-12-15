import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/sync/auth";
import { runEmails, type EmailKind } from "@/lib/email/run";
import { runNotifHelpWelcome } from "@/lib/email/notifHelp";
import { runWeeklyPopupEmail } from "@/lib/weeklyPopup/email";

// E-mails planifiés. Planification : workflow GitHub `.github/workflows/emails.yml`,
// toutes les 15 minutes, `POST /api/emails?kind=tick` (plus aucun cron Vercel :
// ils ne passent qu'une fois par jour et par entrée). Un tick lance, dans cet
// ordre, résultat du matin (9h-12h Paris, quand le calcul est fini), relance
// (10h-13h), rappel du soir (cible 20h, ou 3h avant la deadline), la popup
// hebdo et le mail « active tes notifs ». Chaque type décide seul s'il est dû ;
// la déduplication (`email_log`, un envoi par joueur, type et clé) rend les
// passages répétés sans danger.
// Manuel : `kind=result|relance|reminder|popup|notifhelp`, `force=1` ignore les
// horaires, `dry_run=1` calcule sans envoyer ni journaliser, `only_owner=1` limite
// au compte du propriétaire (OWNER_USER_ID, jamais un identifiant passé en
// paramètre : le mode ne peut que restreindre).
// Garde d'authentification : Bearer SYNC_SECRET ou CRON_SECRET.
export const maxDuration = 300;
export const runtime = "nodejs";

const KINDS: Record<string, EmailKind[]> = {
  tick: ["RESULT", "RELANCE", "REMINDER"],
  result: ["RESULT"],
  relance: ["RELANCE"],
  reminder: ["REMINDER"],
};

const POPUP_KINDS = new Set(["tick", "popup"]);
const NOTIF_HELP_KINDS = new Set(["tick", "notifhelp"]);

async function handle(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const kindParam = params.get("kind") ?? "";
  const kinds = KINDS[kindParam];
  const withPopup = POPUP_KINDS.has(kindParam);
  const withNotifHelp = NOTIF_HELP_KINDS.has(kindParam);
  if (!kinds && !withPopup && !withNotifHelp) return NextResponse.json({ error: "kind inconnu." }, { status: 400 });

  let onlyUserId: string | undefined;
  if (params.get("only_owner") === "1") {
    const owner = process.env.OWNER_USER_ID ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(owner)) {
      return NextResponse.json({ error: "OWNER_USER_ID absent ou invalide." }, { status: 400 });
    }
    onlyUserId = owner;
  }
  const options = { force: params.get("force") === "1", dryRun: params.get("dry_run") === "1", onlyUserId };

  // Chaque type est isolé : l'un qui plante ne bloque pas l'autre.
  const results: Record<string, unknown> = {};
  for (const kind of kinds ?? []) {
    results[kind] = await runEmails(kind, Date.now(), options).catch((error: unknown) => ({
      error: error instanceof Error ? error.message : "Erreur inconnue.",
    }));
  }
  if (withNotifHelp) {
    results.NOTIF_HELP = await runNotifHelpWelcome(Date.now(), options).catch((error: unknown) => ({
      error: error instanceof Error ? error.message : "Erreur inconnue.",
    }));
  }
  if (withPopup) {
    results.POPUP = await runWeeklyPopupEmail({
      dryRun: options.dryRun,
      onlyUserId,
      deadlineMs: Date.now() + (maxDuration - 30) * 1000,
    }).catch((error: unknown) => ({ error: error instanceof Error ? error.message : "Erreur inconnue." }));
  }
  const failed = Object.values(results).some((value) => typeof value === "object" && value !== null && "error" in value);
  return NextResponse.json(results, { status: failed ? 500 : 200 });
}

export const GET = handle;
export const POST = handle;
