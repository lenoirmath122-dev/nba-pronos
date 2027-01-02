// Client Supabase simulé EN MÉMOIRE pour les tests du Journal de la nuit (Lot 1c) :
// aucune base, aucun Docker. Couvre ce que load.ts et generate.ts utilisent
// (select/eq/neq/in/not/gte/gt/lt/order/limit/maybeSingle, insert/update/delete/upsert,
// rpc). Réservé aux tests ; le SQL de la migration, lui, n'est PAS exécuté ici.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Row = Record<string, any>;
export type FakeDb = Record<string, Row[]>;
type Result = { data: any; error: { message: string } | null };

let counter = 0;
export const newUuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

export function fakeSupabase(db: FakeDb, rpcs: Record<string, (args: any) => unknown> = {}) {
  const log: { table: string; op: string; payload?: unknown }[] = [];
  const rows = (table: string) => (db[table] ??= []);

  function from(table: string) {
    type Mode = "select" | "update" | "delete" | "upsert" | "insert";
    let mode: Mode = "select";
    let patch: Row | Row[] | undefined;
    let onConflict: string[] = [];
    const filters: ((r: Row) => boolean)[] = [];
    let orderBy: { col: string; asc: boolean } | undefined;
    let lim: number | undefined;
    let single = false;

    const exec = (): Result => {
      log.push({ table, op: mode, payload: patch });
      if (mode === "insert") {
        const list = (Array.isArray(patch) ? patch : [patch!]).map((r) => ({ id: newUuid(), ...r }));
        rows(table).push(...list);
        return { data: list, error: null };
      }
      if (mode === "upsert") {
        const out: Row[] = [];
        for (const r of Array.isArray(patch) ? patch : [patch!]) {
          const hit = rows(table).find((x) => onConflict.every((c) => x[c] === r[c]));
          if (hit) Object.assign(hit, r);
          else rows(table).push({ ...r });
          out.push(hit ?? r);
        }
        return { data: out, error: null };
      }
      let matched = rows(table).filter((r) => filters.every((f) => f(r)));
      if (mode === "update") {
        for (const r of matched) Object.assign(r, patch);
        return { data: matched, error: null };
      }
      if (mode === "delete") {
        db[table] = rows(table).filter((r) => !matched.includes(r));
        return { data: matched, error: null };
      }
      if (orderBy) {
        const { col, asc } = orderBy;
        matched = [...matched].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1));
      }
      if (lim !== undefined) matched = matched.slice(0, lim);
      matched = matched.map((r) => ({ ...r }));
      return { data: single ? (matched[0] ?? null) : matched, error: null };
    };

    const b: any = {
      select: () => b,
      insert: (p: Row | Row[]) => ((mode = "insert"), (patch = p), b),
      update: (p: Row) => ((mode = "update"), (patch = p), b),
      delete: () => ((mode = "delete"), b),
      upsert: (p: Row | Row[], o?: { onConflict?: string }) => ((mode = "upsert"), (patch = p), (onConflict = (o?.onConflict ?? "id").split(",")), b),
      eq: (c: string, v: any) => (filters.push((r) => r[c] === v), b),
      neq: (c: string, v: any) => (filters.push((r) => r[c] !== v), b),
      in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), b),
      gte: (c: string, v: any) => (filters.push((r) => r[c] >= v), b),
      gt: (c: string, v: any) => (filters.push((r) => r[c] > v), b),
      lt: (c: string, v: any) => (filters.push((r) => r[c] < v), b),
      not: (c: string, op: string, v: any) => {
        if (op === "in") {
          const set = String(v).replace(/^\(|\)$/g, "").split(",");
          filters.push((r) => !set.includes(String(r[c])));
        } else if (op === "is") filters.push((r) => (v === null ? r[c] != null : r[c] !== v));
        return b;
      },
      order: (col: string, o?: { ascending?: boolean }) => ((orderBy = { col, asc: o?.ascending !== false }), b),
      limit: (n: number) => ((lim = n), b),
      maybeSingle: () => ((single = true), b),
      then: (resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) => {
        try {
          return Promise.resolve(exec()).then(resolve, reject);
        } catch (e) {
          return Promise.reject(e).then(resolve, reject);
        }
      },
    };
    return b;
  }

  return {
    from,
    rpc: async (name: string, args: any): Promise<Result> => {
      log.push({ table: `rpc:${name}`, op: "rpc", payload: args });
      const fn = rpcs[name];
      if (!fn) return { data: null, error: { message: `rpc inconnue : ${name}` } };
      try {
        return { data: fn(args), error: null };
      } catch (e) {
        return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
      }
    },
    log,
  };
}

/** Réplique JS de night_journal_reserve (SQL) : même règles, pour tester l'orchestration. */
export function reserveRpc(db: FakeDb) {
  return (a: { p_competition: string; p_date: string; p_replace_version: number | null; p_generation: string; p_theme: string }) => {
    const theme = ["default", "christmas", "nba_cup", "playoffs"].includes(a.p_theme) ? a.p_theme : "default";
    const list = (db.night_journal_editions ??= []);
    const same = (r: Row) => r.competition_id === a.p_competition && r.recap_date === a.p_date;
    const current = list.filter((r) => same(r) && !["SUPERSEDED", "ARCHIVED"].includes(r.status));
    if (a.p_replace_version !== null) {
      // Migration (après revue) : seules GENERATING, DRAFT et BLOCKED peuvent être remplacées ; une PUBLISHED jamais.
      const hit = current.find((r) => r.version === a.p_replace_version && ["GENERATING", "DRAFT", "BLOCKED"].includes(r.status));
      if (!hit) return null;
      hit.status = "SUPERSEDED";
    } else if (current.length) return null;
    const version = Math.max(0, ...list.filter(same).map((r) => r.version)) + 1;
    const row = { id: newUuid(), competition_id: a.p_competition, recap_date: a.p_date, version, status: "GENERATING", theme_key: theme, generation_id: a.p_generation, generation_started_at: new Date().toISOString(), content: null };
    list.push(row);
    return row.id;
  };
}

/** Réplique JS de la sélection d'édition et du filtre des noms de `current_night_journal` (migration, version après revue). */
export function currentRpc(db: FakeDb, uid: string | null, nowMs = Date.now()) {
  return (a: { p_edition?: string | null } = {}) => {
    if (!uid) return null;
    const list = db.night_journal_editions ?? [];
    let e: Row | undefined;
    if (!a.p_edition) {
      const active = new Set((db.competitions ?? []).filter((c) => c.status === "ACTIVE" && c.night_journal === true).map((c) => c.id));
      e = list
        .filter((r) => active.has(r.competition_id) && r.status === "PUBLISHED" && r.content && (!r.expires_at || Date.parse(r.expires_at) > nowMs))
        .sort((x, y) => (y.recap_date as string).localeCompare(x.recap_date as string) || y.version - x.version)[0];
    } else {
      e = list.find((r) => r.id === a.p_edition && ["PUBLISHED", "EXPIRED"].includes(r.status) && r.content);
    }
    if (!e) return null;
    const seen = (db.night_journal_views ?? []).some((v) => v.edition_id === e!.id && v.user_id === uid);
    const autoShow = e.status === "PUBLISHED" && !!e.published_at && Date.parse(e.published_at) > nowMs - 48 * 3_600_000 && (!e.expires_at || Date.parse(e.expires_at) > nowMs) && !seen;
    const me = (db.night_journal_user_editions ?? []).find((r) => r.edition_id === e!.id && r.user_id === uid)?.content ?? null;
    const ids = [...new Set((JSON.stringify(e.content) + JSON.stringify(me ?? "")).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [])];
    const users = (db.users ?? []).filter((u) => ids.includes(u.id));
    const names = Object.fromEntries(users.filter((u) => u.id === uid || (u.popup_mentions_opt_out === false && u.status === "ACTIVE")).map((u) => [u.id, u.pseudo]));
    const discreet = users.filter((u) => u.popup_mentions_opt_out === true && u.id !== uid).map((u) => u.id);
    return { editionId: e.id, version: e.version, publishedAt: e.published_at, autoShow, content: e.content, me, names, discreet };
  };
}
