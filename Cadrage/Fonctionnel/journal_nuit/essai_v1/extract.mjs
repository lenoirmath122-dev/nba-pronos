// Banc d'essai du Journal de la nuit (Lot 0/1b, 18/12/2026) — extraction.
//
// LECTURE SEULE en prod (service_role, aucun insert/update). Écrit :
//  - fixtures.json (dans ce dossier) : nuits ANONYMISÉES (« Joueur 07 »),
//    seules données envoyées aux modèles ;
//  - la correspondance pseudo <-> code dans le dossier passé en 2e argument
//    (HORS dépôt), pour relire les résultats.
//
// Usage : node --env-file=.env.local Cadrage/Fonctionnel/journal_nuit/essai_v1/extract.mjs <dossier_correspondance>

import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MAPPING_DIR = process.argv[2];
if (!MAPPING_DIR) throw new Error("Dossier de correspondance (hors dépôt) manquant.");

const s = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// Nuits choisies : 1 match (Christmas Cup), 2 matchs (NBA Cup), 1 match du jour (saison régulière).
const NIGHTS = [
  { competitionName: "Christmas Cup", recapDate: "2026-12-18", theme: "christmas" },
  { competitionName: "NBA CUP 2026", recapDate: null, theme: "nba_cup", pickMultiMatch: true },
  { competitionName: "Saison régulière - Semaine 6", recapDate: "2026-11-28", theme: "default" },
];

// Fenêtre du récap : veille 10h -> jour 10h, Paris (hiver UTC+1 pour toutes ces nuits).
const boundary = (d) => new Date(`${d}T09:00:00.000Z`).toISOString();
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const recapDateOf = (iso) => {
  const ms = Date.parse(iso);
  // première frontière 10h Paris (09:00Z) strictement après le coup d'envoi
  let d = new Date(ms).toISOString().slice(0, 10);
  if (ms >= Date.parse(boundary(d))) d = addDays(d, 1);
  return d;
};

async function must(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label} : ${error.message}`);
  return data;
}

const { data: teams } = await s.from("teams").select("id,name,abbreviation");
const teamById = new Map(teams.map((t) => [t.id, t]));

const realPseudo = new Map(); // user_id -> pseudo
const code = new Map(); // user_id -> "Joueur NN"
let counter = 0;
const codeFor = (id) => {
  if (!code.has(id)) code.set(id, `Joueur ${String(++counter).padStart(2, "0")}`);
  return code.get(id);
};

const out = [];
for (const night of NIGHTS) {
  const comp = (await must(s.from("competitions").select("id,name,type").eq("name", night.competitionName), "compétition"))[0];
  let recapDate = night.recapDate;
  if (night.pickMultiMatch) {
    const ms = await must(
      s.from("matches").select("scheduled_at").eq("competition_id", comp.id).eq("status", "FINISHED"),
      "matchs",
    );
    const count = {};
    for (const m of ms) count[recapDateOf(m.scheduled_at)] = (count[recapDateOf(m.scheduled_at)] ?? 0) + 1;
    recapDate = Object.entries(count).filter(([, n]) => n >= 2).sort().at(-1)[0];
  }
  const start = boundary(addDays(recapDate, -1));
  const end = boundary(recapDate);

  const matches = await must(
    s.from("matches")
      .select("id,scheduled_at,status,home_team_id,away_team_id,home_score,away_score,went_to_ot,quarter_scores")
      .eq("competition_id", comp.id).gte("scheduled_at", start).lt("scheduled_at", end).order("scheduled_at"),
    "matchs de la nuit",
  );
  const matchIds = matches.map((m) => m.id);
  const preds = await must(
    s.from("match_predictions")
      .select("user_id,match_id,predicted_winner_team_id,predicted_margin,status,is_winner_correct,margin_diff,winner_points,margin_bonus_points,points_awarded,scored_at,is_admin_corrected")
      .in("match_id", matchIds).neq("status", "DRAFT"),
    "pronos",
  );
  const bets = await must(
    s.from("bets")
      .select("user_id,match_id,description,status,validated_difficulty,calculated_proba,is_calculable,points_awarded,resolution_reason,refusal_reason,structured_player_name,is_admin_corrected")
      .in("match_id", matchIds).not("status", "in", "(DRAFT,SUBMITTED)"),
    "bonus",
  );
  const snapAfterDate = (await must(
    s.from("leaderboard_snapshots").select("snapshot_date").eq("competition_id", comp.id)
      .gte("snapshot_date", recapDate).order("snapshot_date").limit(1),
    "snapshot après",
  ))[0]?.snapshot_date ?? null;
  const snapBeforeDate = (await must(
    s.from("leaderboard_snapshots").select("snapshot_date").eq("competition_id", comp.id)
      .lt("snapshot_date", recapDate).order("snapshot_date", { ascending: false }).limit(1),
    "snapshot avant",
  ))[0]?.snapshot_date ?? null;
  const snap = async (d) =>
    d ? must(s.from("leaderboard_snapshots").select("user_id,rank,total_points").eq("competition_id", comp.id).eq("snapshot_date", d), "snapshot") : [];
  // Après : snapshot du jour s'il existe, sinon les scores en direct (nuit du jour même).
  let after = await snap(snapAfterDate === recapDate ? snapAfterDate : null);
  let afterSource = "snapshot";
  if (after.length === 0) {
    after = await must(s.from("user_scores").select("user_id,total_points").eq("competition_id", comp.id), "user_scores");
    afterSource = "user_scores";
  }
  const before = await snap(snapBeforeDate);

  const next = (await must(
    s.from("matches").select("scheduled_at,home_team_id,away_team_id").eq("competition_id", comp.id)
      .eq("status", "SCHEDULED").gte("scheduled_at", end).not("home_team_id", "is", null).order("scheduled_at").limit(1),
    "prochain match",
  ))[0] ?? null;

  const userIds = [...new Set([...preds, ...bets, ...after].map((r) => r.user_id))];
  const users = await must(s.from("users").select("id,pseudo,status,is_test,popup_mentions_opt_out").in("id", userIds), "joueurs");
  for (const u of users) realPseudo.set(u.id, u.pseudo);
  const userById = new Map(users.map((u) => [u.id, u]));
  // Ordre de codage aléatoire mais stable dans l'exécution.
  for (const id of [...userIds].sort(() => Math.random() - 0.5)) codeFor(id);

  const team = (id) => (id ? { abbr: teamById.get(id)?.abbreviation, name: teamById.get(id)?.name } : null);
  const anonText = (text) => {
    if (!text) return text;
    let t = text;
    for (const [id, pseudo] of realPseudo) if (pseudo && pseudo.length > 2) t = t.split(pseudo).join(codeFor(id));
    return t;
  };

  out.push({
    night_id: `${night.theme}-${recapDate}`,
    competition: { type: comp.type, label: night.competitionName.startsWith("TEST") ? "Compétition" : night.competitionName, theme: night.theme },
    recap_date: recapDate,
    window: { start, end },
    after_source: afterSource,
    matches: matches.map((m) => ({
      ref: m.id.slice(0, 8),
      scheduled_at: m.scheduled_at,
      status: m.status,
      home: team(m.home_team_id),
      away: team(m.away_team_id),
      home_score: m.home_score,
      away_score: m.away_score,
      went_to_ot: m.went_to_ot,
      quarter_scores: m.quarter_scores,
    })),
    players: userIds.map((id) => {
      const u = userById.get(id);
      return { code: codeFor(id), excluded: !u || u.status !== "ACTIVE" || u.is_test, no_mention: !!u?.popup_mentions_opt_out };
    }),
    predictions: preds.map((p) => ({
      player: codeFor(p.user_id),
      match: p.match_id.slice(0, 8),
      predicted_winner: teamById.get(p.predicted_winner_team_id)?.abbreviation ?? null,
      predicted_margin: p.predicted_margin,
      status: p.status,
      scored: p.scored_at !== null,
      is_winner_correct: p.is_winner_correct,
      margin_diff: p.margin_diff,
      winner_points: p.winner_points,
      margin_bonus_points: p.margin_bonus_points,
      points_awarded: p.points_awarded,
      admin_corrected: p.is_admin_corrected,
    })),
    bets: bets.map((b) => ({
      player: codeFor(b.user_id),
      match: b.match_id.slice(0, 8),
      description: anonText(b.description),
      status: b.status,
      difficulty: b.validated_difficulty,
      proba: b.calculated_proba,
      calculable: b.is_calculable,
      points_awarded: b.points_awarded,
      resolution_reason: anonText(b.resolution_reason),
      player_name: b.structured_player_name,
      admin_corrected: b.is_admin_corrected,
    })),
    standings_before: before.map((r) => ({ player: codeFor(r.user_id), total: r.total_points })),
    standings_after: after.map((r) => ({ player: codeFor(r.user_id), total: r.total_points })),
    next_match: next ? { scheduled_at: next.scheduled_at, home: team(next.home_team_id), away: team(next.away_team_id) } : null,
  });
}

writeFileSync(join(HERE, "fixtures.json"), JSON.stringify(out, null, 2));
writeFileSync(
  join(MAPPING_DIR, "journal_essai_correspondance.json"),
  JSON.stringify(Object.fromEntries([...code].map(([id, c]) => [c, realPseudo.get(id) ?? id])), null, 2),
);
for (const n of out) {
  console.log(n.night_id, `${n.matches.length} match(s), ${n.predictions.length} pronos, ${n.bets.length} bonus, ${n.players.length} joueurs, après=${n.after_source}, avant=${n.standings_before.length} lignes`);
}
