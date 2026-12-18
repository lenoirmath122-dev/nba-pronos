import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceClient } from "@/lib/supabase/service";
import { detokenize, type TokenUserInfo } from "@/lib/weeklyPopup/tokens";
import { isNightJournalEnabled } from "./flag";
import { journalHeadline } from "./notifyText";
import type { EditionStatus, JournalEditionContent, PersonalEdition } from "./content";

// Journal de la nuit — ce que le récap du matin (push et e-mail) a besoin de
// savoir de l'édition du jour. Lecture seule, ne lève jamais.
//
//   off     Journal éteint (NIGHT_JOURNAL_ENABLED absent ou compétition sans Journal) :
//           le récap reste exactement celui d'avant.
//   pending aucune édition, ou génération en cours : elle peut encore arriver.
//   none    une édition existe mais n'est pas publiée (brouillon, bloquée,
//           programmée plus tard…) : récap sans lien.
//   ready   édition PUBLISHED non expirée : titres pour les notifications.

type Client = SupabaseClient;

export type JournalNotice =
  | { kind: "off" }
  | { kind: "pending" }
  | { kind: "none"; status: EditionStatus }
  | { kind: "ready"; editionId: string; leagueTitle: string; headlineFor: (userId: string) => string };

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

type EditionRow = { id: string; status: EditionStatus; content: JournalEditionContent | null; expires_at: string | null };

export async function loadJournalNotice(
  recapDate: string,
  nowMs: number,
  userIds: string[],
  deps: { client?: Client } = {},
): Promise<JournalNotice> {
  try {
    if (!isNightJournalEnabled()) return { kind: "off" };
    const supabase = deps.client ?? getServiceClient();
    const { data: comp, error: compError } = await supabase
      .from("competitions")
      .select("id, night_journal")
      .eq("status", "ACTIVE")
      .maybeSingle<{ id: string; night_journal: boolean | null }>();
    if (compError || !comp || comp.night_journal !== true) return { kind: "off" };

    const { data, error } = await supabase
      .from("night_journal_editions")
      .select("id, status, content, expires_at")
      .eq("competition_id", comp.id)
      .eq("recap_date", recapDate)
      .not("status", "in", "(SUPERSEDED,ARCHIVED)");
    if (error) return { kind: "off" };
    const edition = ((data ?? []) as EditionRow[])[0];
    if (!edition || edition.status === "GENERATING") return { kind: "pending" };
    const expired = edition.expires_at !== null && Date.parse(edition.expires_at) <= nowMs;
    if (edition.status !== "PUBLISHED" || !edition.content || expired) return { kind: "none", status: edition.status };

    const personal = new Map<string, PersonalEdition>();
    if (userIds.length > 0) {
      const { data: rows } = await supabase
        .from("night_journal_user_editions")
        .select("user_id, content")
        .eq("edition_id", edition.id)
        .in("user_id", userIds);
      for (const row of (rows ?? []) as { user_id: string; content: PersonalEdition | null }[]) {
        if (row.content) personal.set(row.user_id, row.content);
      }
    }

    // Les titres peuvent citer un joueur par jeton : résolus ici, avec la même règle que la popup.
    const rawLeague = edition.content.league.titre;
    const rawTitles = [rawLeague, ...[...personal.values()].map((p) => p.editorial.titre)];
    const ids = [...new Set(rawTitles.flatMap((t) => t.match(UUID_RE) ?? []).map((id) => id.toLowerCase()))];
    const users = new Map<string, TokenUserInfo>();
    if (ids.length > 0) {
      const { data: rows } = await supabase.from("users").select("id, pseudo, popup_mentions_opt_out").in("id", ids).eq("status", "ACTIVE");
      for (const r of (rows ?? []) as { id: string; pseudo: string; popup_mentions_opt_out: boolean }[]) {
        users.set(r.id.toLowerCase(), { pseudo: r.pseudo, popupMentionsOptOut: r.popup_mentions_opt_out === true });
      }
    }
    const plain = (text: string) => detokenize(text, users).replace(/@/g, "");
    const leagueTitle = plain(rawLeague);
    const titles = new Map([...personal].map(([id, p]) => [id, plain(p.editorial.titre)]));
    return {
      kind: "ready",
      editionId: edition.id,
      leagueTitle,
      headlineFor: (userId) => journalHeadline(titles.get(userId), leagueTitle),
    };
  } catch (error) {
    console.error("[night-journal] lecture de l'édition pour le récap : échec non bloquant", error instanceof Error ? error.name : "Error");
    return { kind: "off" };
  }
}
