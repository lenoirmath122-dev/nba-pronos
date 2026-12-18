import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceClient } from "@/lib/supabase/service";
import type { EditionStatus } from "./content";

// Journal de la nuit — PUBLICATION, base commune des Lots 3 (admin) et 4
// (notification), 18/12/2026. Seul point d'écriture du statut d'une édition
// déjà générée : l'admin publie, programme, dépublie, archive ; le cron publie
// les éditions programmées échues. La génération (generate.ts) reste seule à
// écrire GENERATING → DRAFT | BLOCKED | PUBLISHED (publication automatique) et
// SUPERSEDED (régénération, via night_journal_reserve).
//
// Toute modification de ce fichier change l'interface des deux lots : la faire
// dans une PR à part.
//
// Règles :
// - une transition s'applique seulement depuis le statut lu (mise à jour
//   conditionnelle `.eq("status", from)`) : deux admins ou l'admin et le cron
//   ne se marchent pas dessus, le second reçoit `conflict` ;
// - BLOCKED ne se publie pas directement : il faut régénérer (Lot 3) ou que
//   l'admin le « débloque » explicitement (`force: true`), décision tracée par
//   `published_by` ;
// - dépublier (PUBLISHED → DRAFT) garde les vues : republier ne réaffiche pas
//   la popup à ceux qui l'ont déjà vue ;
// - l'expiration n'est pas une transition : `expires_at` borne l'affichage dans
//   la RPC current_night_journal ; EXPIRED sert à l'archivage explicite.

type Client = SupabaseClient;

export const PUBLISH_ACTIONS = ["publish", "schedule", "unschedule", "unpublish", "archive"] as const;
export type PublishAction = (typeof PUBLISH_ACTIONS)[number];

/** Statuts de départ autorisés par action (BLOCKED → publish seulement avec `force`). */
export const TRANSITIONS: Record<PublishAction, { from: readonly EditionStatus[]; to: EditionStatus }> = {
  publish: { from: ["DRAFT", "SCHEDULED", "BLOCKED"], to: "PUBLISHED" },
  schedule: { from: ["DRAFT", "BLOCKED"], to: "SCHEDULED" },
  unschedule: { from: ["SCHEDULED"], to: "DRAFT" },
  unpublish: { from: ["PUBLISHED"], to: "DRAFT" },
  archive: { from: ["DRAFT", "BLOCKED", "SCHEDULED", "PUBLISHED", "EXPIRED"], to: "ARCHIVED" },
};

export type TransitionOptions = {
  nowMs: number;
  /** Admin qui agit ; null pour le cron. */
  by: string | null;
  /** Requis pour `schedule` : instant de publication (ISO), dans le futur. */
  publishAt?: string;
  /** Facultatif pour `publish` / `schedule` : fin d'affichage automatique (ISO). */
  expiresAt?: string | null;
  /** Autorise publish/schedule depuis BLOCKED (décision de l'admin). */
  force?: boolean;
};

export type TransitionCheck = { ok: true; to: EditionStatus; patch: Record<string, unknown> } | { ok: false; reason: string };

/** Pur : vérifie la transition et calcule la mise à jour de la ligne. */
export function planTransition(from: EditionStatus, action: PublishAction, o: TransitionOptions): TransitionCheck {
  const t = TRANSITIONS[action];
  if (!t.from.includes(from)) return { ok: false, reason: `transition « ${action} » impossible depuis ${from}` };
  if (from === "BLOCKED" && (action === "publish" || action === "schedule") && !o.force) {
    return { ok: false, reason: "édition bloquée : régénérer, ou forcer la publication" };
  }
  const nowIso = new Date(o.nowMs).toISOString();
  if (o.expiresAt !== undefined && o.expiresAt !== null && Date.parse(o.expiresAt) <= o.nowMs) {
    return { ok: false, reason: "la fin d'affichage doit être dans le futur" };
  }
  switch (action) {
    case "publish":
      return {
        ok: true,
        to: t.to,
        patch: {
          status: t.to,
          published_at: nowIso,
          published_by: o.by,
          publish_at: null,
          ...(o.expiresAt !== undefined ? { expires_at: o.expiresAt } : {}),
        },
      };
    case "schedule": {
      if (!o.publishAt || Number.isNaN(Date.parse(o.publishAt))) return { ok: false, reason: "date de publication manquante" };
      if (Date.parse(o.publishAt) <= o.nowMs) return { ok: false, reason: "la date de publication doit être dans le futur" };
      if (o.expiresAt && Date.parse(o.expiresAt) <= Date.parse(o.publishAt)) {
        return { ok: false, reason: "la fin d'affichage doit suivre la publication" };
      }
      return {
        ok: true,
        to: t.to,
        patch: { status: t.to, publish_at: o.publishAt, published_by: o.by, ...(o.expiresAt !== undefined ? { expires_at: o.expiresAt } : {}) },
      };
    }
    case "unschedule":
      return { ok: true, to: t.to, patch: { status: t.to, publish_at: null } };
    case "unpublish":
      return { ok: true, to: t.to, patch: { status: t.to, published_at: null } };
    case "archive":
      return { ok: true, to: t.to, patch: { status: t.to, publish_at: null } };
  }
}

export type TransitionResult =
  | { ok: true; editionId: string; from: EditionStatus; to: EditionStatus }
  | { ok: false; editionId: string; reason: string; conflict?: boolean };

/** Applique une transition à une édition. Ne lève jamais. */
export async function applyEditionTransition(
  editionId: string,
  action: PublishAction,
  o: TransitionOptions,
  deps: { client?: Client } = {},
): Promise<TransitionResult> {
  try {
    const supabase = deps.client ?? getServiceClient();
    const { data: row, error } = await supabase
      .from("night_journal_editions")
      .select("id, status, content")
      .eq("id", editionId)
      .maybeSingle();
    if (error) return { ok: false, editionId, reason: `lecture : ${error.message}` };
    if (!row) return { ok: false, editionId, reason: "édition introuvable" };
    const from = row.status as EditionStatus;
    if ((action === "publish" || action === "schedule") && !row.content) {
      return { ok: false, editionId, reason: "édition sans contenu" };
    }
    const plan = planTransition(from, action, o);
    if (!plan.ok) return { ok: false, editionId, reason: plan.reason };
    const { data: updated, error: updateError } = await supabase
      .from("night_journal_editions")
      .update(plan.patch)
      .eq("id", editionId)
      .eq("status", from)
      .select("id");
    if (updateError) return { ok: false, editionId, reason: `écriture : ${updateError.message}` };
    if (!updated || updated.length === 0) return { ok: false, editionId, reason: "statut modifié entre-temps", conflict: true };
    return { ok: true, editionId, from, to: plan.to };
  } catch (e) {
    return { ok: false, editionId, reason: e instanceof Error ? e.message : "erreur inconnue" };
  }
}

/** Raccourci : publier maintenant. */
export function publishEdition(editionId: string, o: Omit<TransitionOptions, "publishAt">, deps: { client?: Client } = {}) {
  return applyEditionTransition(editionId, "publish", o, deps);
}

/**
 * Cron (Lot 4) : publie les éditions SCHEDULED dont l'heure est passée, sur
 * les compétitions dont le Journal est allumé. Rend les éditions publiées.
 * Ne lève jamais.
 */
export async function publishDueEditions(
  nowMs: number,
  deps: { client?: Client } = {},
): Promise<{ published: string[]; errors: string[] }> {
  const published: string[] = [];
  const errors: string[] = [];
  try {
    const supabase = deps.client ?? getServiceClient();
    const { data, error } = await supabase
      .from("night_journal_editions")
      .select("id, competition_id, publish_at")
      .eq("status", "SCHEDULED");
    if (error) return { published, errors: [`lecture : ${error.message}`] };
    const due = (data ?? []).filter((r: { publish_at: string | null }) => r.publish_at && Date.parse(r.publish_at) <= nowMs);
    for (const r of due as { id: string }[]) {
      const res = await applyEditionTransition(r.id, "publish", { nowMs, by: null }, { client: supabase });
      if (res.ok) published.push(r.id);
      else if (!res.conflict) errors.push(`${r.id} : ${res.reason}`);
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "erreur inconnue");
  }
  return { published, errors };
}
