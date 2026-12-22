import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { TEST_SITE_URL } from "@/lib/testEnv/config";
import { generateNightJournal } from "@/lib/nightJournal/generate";
import { seenSnapshot } from "@/lib/badges/display";
import { getShowcaseBadges } from "@/lib/queries/badges";
import { boxScoreSheetSchema } from "@/lib/boxScores/schema";
import { recapBoundaryIso } from "@/lib/recaps/period";
import { ADMIN, PLAYERS, THOMAS } from "./content";
import { buildDataset, buildTeams, loadNbaStats, uid } from "./dataset";
import { createTestJournalWriter } from "./journalWriter";
import { assertAllowedTarget, readTestEnv, refOf } from "./target";

// Remet la base de TEST dans son état de départ : `npm run test:reset`.
// Refuse toute base hors liste blanche (target.ts). N'affiche aucun secret.

const CREDENTIALS_FILE = path.resolve(import.meta.dirname, "../../.env.test-comptes.local");
const started = Date.now();
const env = readTestEnv();
// `--url=` ne sert qu'à prouver le refus d'une autre base.
const url = process.argv.find((a) => a.startsWith("--url="))?.slice(6) ?? env.TEST_SUPABASE_URL;
const serviceKey = env.TEST_SUPABASE_SERVICE_ROLE_KEY;
assertAllowedTarget(url, serviceKey);

process.env.NEXT_PUBLIC_SUPABASE_URL = url;
process.env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
// L'appli lit plusieurs tables sans ordre : en cas d'égalité, le podium du
// Journal changerait d'une fois à l'autre. On impose l'ordre ici, sans toucher à l'appli.
const ORDER_KEYS: Record<string, string> = { user_scores: "user_id", leaderboard_snapshots: "user_id", users: "id", match_predictions: "id", bets: "id" };
const orderedFetch: typeof fetch = (input, init) => {
  const target = new URL(String(input instanceof Request ? input.url : input));
  const key = ORDER_KEYS[target.pathname.split("/rest/v1/")[1] ?? ""];
  if (key && (init?.method ?? "GET") === "GET" && !target.searchParams.has("order")) target.searchParams.set("order", `${key}.asc`);
  return fetch(target, init);
};
const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: orderedFetch } });

function must<T>(label: string, result: { data: T; error: { message: string } | null } | { data: T; error: null }): T {
  if (result.error) throw new Error(`${label} : ${result.error.message}`);
  return result.data;
}
async function pool<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
  }));
}

/** Mots de passe stables d'une réinitialisation à l'autre, gardés hors de Git. */
function passwords(): { player: string; admin: string } {
  const previous = existsSync(CREDENTIALS_FILE) ? readFileSync(CREDENTIALS_FILE, "utf8") : "";
  const read = (name: string) => new RegExp(`^${name}=(.+)$`, "m").exec(previous)?.[1].trim();
  const fresh = () => `Panier-${randomBytes(9).toString("base64url")}-7`;
  const player = read("MOT_DE_PASSE_JOUEURS") ?? fresh();
  const admin = read("MOT_DE_PASSE_ADMIN") ?? fresh();
  writeFileSync(CREDENTIALS_FILE, [
    "# Version de test de Panier Ballon : ne jamais committer (ignoré par Git).",
    `LIEN_ACCES=${TEST_SITE_URL}/?cle=${env.TEST_ACCESS_KEY ?? ""}${env.TEST_VERCEL_SHARE ? `&_vercel_share=${env.TEST_VERCEL_SHARE}` : ""}`,
    `BOITE_DE_TEST=${TEST_SITE_URL}/boite-test`,
    `JOUEUR_REGULIER=${THOMAS}@example.com`,
    `MOT_DE_PASSE_JOUEURS=${player}`,
    `ADMIN=${ADMIN.slug}@example.com`,
    `MOT_DE_PASSE_ADMIN=${admin}`,
    `# Autres joueurs, même mot de passe : ${PLAYERS.filter((p) => p.slug !== THOMAS).map((p) => `${p.slug}@example.com`).join(", ")}`,
    "",
  ].join("\n"));
  return { player, admin };
}

async function emptyBucket(bucket: string) {
  const walk = async (prefix: string): Promise<string[]> => {
    const entries = must(`lecture ${bucket}`, await db.storage.from(bucket).list(prefix, { limit: 1000 })) ?? [];
    const nested = await Promise.all(entries.map((e) => {
      const full = prefix ? `${prefix}/${e.name}` : e.name;
      return e.id ? Promise.resolve([full]) : walk(full);
    }));
    return nested.flat();
  };
  const files = await walk("");
  if (files.length) must(`vidage ${bucket}`, await db.storage.from(bucket).remove(files));
}

async function main() {
  console.log(`Base de test ${refOf(url)} : remise à zéro…`);
  const stats = loadNbaStats();
  const teams = buildTeams(stats);
  const data = buildDataset(started, stats, teams);
  for (const s of data.sheets) boxScoreSheetSchema.parse(s.sheet);

  must("vidage", await db.schema("test_env").rpc("wipe"));
  await Promise.all(["avatars", "league-logos", "box-scores"].map(emptyBucket));

  must("équipes", await db.from("teams").insert(teams));
  const secret = passwords();
  await pool(data.users, 5, async (u) => {
    const { error } = await db.auth.admin.createUser({
      id: u.id, email: u.email, password: u.slug === ADMIN.slug ? secret.admin : secret.player, email_confirm: true, user_metadata: { pseudo: u.pseudo },
    });
    if (error) throw new Error(`compte ${u.slug} : ${error.message}`);
  });
  for (const u of data.users) {
    const rows = must(`profil ${u.slug}`, await db.from("users").update({ ...u.profile, pseudo: u.pseudo }).eq("id", u.id).select("id"));
    if (rows?.length !== 1) throw new Error(`Profil absent : ${u.slug}`);
  }

  for (const [table, rows] of data.tables) {
    const chunks = Array.from({ length: Math.ceil(rows.length / 400) }, (_, i) => rows.slice(i * 400, (i + 1) * 400));
    // En série : l'ordre des lignes doit rester le même d'une fois à l'autre.
    for (const chunk of chunks) must(`écriture ${table}`, await db.from(table).insert(chunk));
  }
  // Le trigger trg_bets_set_rejected_at met l'heure courante à l'insertion.
  const bets = data.tables.find(([t]) => t === "bets")![1];
  for (const b of bets.filter((x) => x.rejected_at)) must("bonus refusé", await db.from("bets").update({ rejected_at: b.rejected_at }).eq("id", b.id as string));

  const publishedAt = Date.parse(recapBoundaryIso(data.day)); // toujours passé, et stable d'un lancement à l'autre
  const [journal] = await Promise.all([
    generateNightJournal(data.day, publishedAt, { deps: { client: db, writer: () => createTestJournalWriter(uid(`joueur:${THOMAS}`)), load: { getTeams: async () => teams } } }),
    pool(data.sheets, 8, async ({ path: file, sheet }) => {
      must(`feuille ${file}`, await db.storage.from("box-scores").upload(file, JSON.stringify(sheet), { contentType: "application/json", upsert: true }));
    }),
  ]);
  if (journal.action !== "generated" || journal.status !== "PUBLISHED") throw new Error(`Journal de la nuit : ${JSON.stringify(journal)}`);

  // Liste interne lue sans ordre par l'appli : triée pour un état identique à chaque fois.
  const edition = must("lecture du Journal", await db.from("night_journal_editions").select("facts_snapshot").eq("id", journal.editionId).single()) as { facts_snapshot: { mentionnables?: string[] } };
  const facts = { ...edition.facts_snapshot, mentionnables: [...(edition.facts_snapshot.mentionnables ?? [])].sort() };
  must("tri du Journal", await db.from("night_journal_editions").update({ facts_snapshot: facts }).eq("id", journal.editionId));

  // Contrôle : le classement calculé par la base = celui du jeu de données.
  const scores = must("classement", await db.from("user_scores").select("user_id, total_points, correct_match_winners, exact_margins").eq("competition_id", data.competitionId)) as { user_id: string; total_points: number; correct_match_winners: number; exact_margins: number }[];
  const expected = new Map(data.finalStandings.map((r) => [r.user_id, r]));
  const wrong = scores.filter((s) => {
    const e = expected.get(s.user_id);
    return !e || e.total_points !== s.total_points || e.correct_match_winners !== s.correct_match_winners || e.exact_margins !== s.exact_margins;
  });
  if (scores.length !== PLAYERS.length || wrong.length) throw new Error(`Classement incohérent : ${scores.length} joueurs, ${wrong.length} écart(s).`);

  // Badges déjà gagnés = déjà vus : un joueur régulier ne les voit pas défiler à sa connexion.
  (globalThis as { __testEnvDb?: unknown }).__testEnvDb = db;
  const badges = await getShowcaseBadges(PLAYERS.map((p) => uid(`joueur:${p.slug}`)));
  must("badges vus", await db.from("user_seen_state").insert(
    [...badges].map(([user_id, b]) => ({ user_id, key: "badges-seen", value: JSON.stringify(seenSnapshot(b.badges)), updated_at: recapBoundaryIso(data.day) })),
  ));

  await refreshSite();

  const print = must("empreinte", await db.schema("test_env").rpc("fingerprint")) as Record<string, unknown>;
  const ordered = Object.fromEntries(Object.entries(print).sort(([a], [b]) => a.localeCompare(b)));
  if (process.argv.includes("--detail")) console.log(JSON.stringify(ordered, null, 1));
  const count = (s: string) => data.matches.filter((m) => m.status === s).length;
  console.log(`Matchs : ${count("FINISHED")} terminés, ${count("IN_PROGRESS")} en cours, ${count("SCHEDULED")} à venir. Joueurs : ${PLAYERS.length} + 1 admin.`);
  console.log(`Empreinte : ${createHash("sha256").update(JSON.stringify(ordered)).digest("hex").slice(0, 16)}`);
  console.log(`Identifiants : ${CREDENTIALS_FILE}`);
  console.log(`Terminé en ${Math.round((Date.now() - started) / 1000)} s.`);
}

/** Vide les caches du site de test, sinon il montrerait l'ancien état quelques minutes. */
async function refreshSite() {
  const site = process.env.TEST_RESET_SITE_URL ?? TEST_SITE_URL;
  if (!env.TEST_ACCESS_KEY) return console.log("Caches du site : non vidés (TEST_ACCESS_KEY absente).");
  try {
    const signal = AbortSignal.timeout(20_000);
    const cookies = [`pb_test_acces=${createHash("sha256").update(env.TEST_ACCESS_KEY).digest("hex")}`];
    // Protection Vercel des préversions : le lien partageable donne un cookie de passage.
    const share = process.env.TEST_RESET_SHARE ?? env.TEST_VERCEL_SHARE;
    if (share) {
      const pass = await fetch(`${site}/robots.txt?_vercel_share=${share}`, { redirect: "manual", signal });
      cookies.push(...pass.headers.getSetCookie().map((c) => c.split(";")[0]));
    }
    const res = await fetch(`${site}/api/test-env/refresh`, { method: "POST", headers: { cookie: cookies.join("; ") }, redirect: "manual", signal });
    console.log(res.ok ? "Caches du site : vidés." : `Caches du site : NON vidés (réponse ${res.status}).`);
  } catch {
    console.log("Caches du site : NON vidés (site injoignable). Relance la commande plus tard, ou attends 10 minutes.");
  }
}

await main();
