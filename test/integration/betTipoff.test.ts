// Proba provisoire à la soumission, définitive au coup d'envoi : trigger
// track_bet_proba et fonction finalize_bet_proba (migration 20261228190000).

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createActiveCompetition, createSignedInTestUser, deleteCompetitionCascade, newRunId, purgeLeftoverTestUsers, serviceClient } from "./fixtures";

const RUN_ID = newRunId();
const EMAIL_DOMAIN = "@bet-tipoff-test.local";
const HOUR = 3600 * 1000;

let competitionId: string;
let seriesId: string;
let user: Awaited<ReturnType<typeof createSignedInTestUser>>;
let gameNumber = 0;

beforeAll(async () => {
  await purgeLeftoverTestUsers(EMAIL_DOMAIN);
  competitionId = await createActiveCompetition({ runId: RUN_ID, type: "PLAYOFFS" });
  const { data, error } = await serviceClient
    .from("series")
    .insert({ competition_id: competitionId, round: "NBA_FINALS", slot_index: 0, official_status: "SCHEDULED" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message);
  seriesId = data.id;
  user = await createSignedInTestUser("a", RUN_ID, EMAIL_DOMAIN);
});

beforeEach(() => clearMatches());

afterAll(async () => {
  await deleteCompetitionCascade(competitionId);
  await serviceClient.auth.admin.deleteUser(user.id);
});

/** Une série n'accepte que 7 matchs : les précédents ne servent plus. */
async function clearMatches() {
  await serviceClient.from("bets").delete().eq("series_id", seriesId);
  await serviceClient.from("matches").delete().eq("series_id", seriesId);
  gameNumber = 0;
}

async function createBet(options: { status?: string; tipoffInHours?: number; bet?: Record<string, unknown> } = {}) {
  const { data: match, error: matchError } = await serviceClient
    .from("matches")
    .insert({
      competition_id: competitionId,
      series_id: seriesId,
      game_number: ++gameNumber,
      scheduled_at: new Date(Date.now() + (options.tipoffInHours ?? -1) * HOUR).toISOString(),
      status: options.status ?? "IN_PROGRESS",
    })
    .select("id")
    .single();
  if (matchError || !match) throw new Error(matchError?.message);
  const { data: bet, error } = await serviceClient
    .from("bets")
    .insert({
      competition_id: competitionId,
      user_id: user.id,
      scope: "MATCH",
      series_id: seriesId,
      match_id: match.id,
      description: `Test coup d'envoi ${gameNumber}`,
      proposed_category: "SCORE_TOTAL",
      validated_category: "SCORE_TOTAL",
      proposed_difficulty: 3,
      validated_difficulty: 2,
      suggested_difficulty: 2,
      is_calculable: true,
      calculated_proba: 0.6,
      status: "VALIDATED",
      validated_at: new Date(Date.now() - 5 * HOUR).toISOString(),
      ...options.bet,
    })
    .select("id, validated_at")
    .single();
  if (error || !bet) throw new Error(error?.message);
  return { betId: bet.id as string, matchId: match.id as string, validatedAt: bet.validated_at as string };
}

async function finalize(bet: { betId: string; validatedAt: string }, proba: number | null = 0.3, difficulty: number | null = 4) {
  const { data, error } = await serviceClient.rpc("finalize_bet_proba", {
    p_bet_id: bet.betId,
    p_validated_at: bet.validatedAt,
    p_proba: proba,
    p_difficulty: difficulty,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

async function read(betId: string) {
  const { data } = await serviceClient
    .from("bets")
    .select("status, calculated_proba, suggested_difficulty, validated_difficulty, initial_proba, initial_proba_at, initial_difficulty, final_proba, final_proba_at, difficulty_fixed_by_admin")
    .eq("id", betId)
    .single();
  return data!;
}

describe("finalize_bet_proba", () => {
  it("fige proba et difficulté, garde la valeur initiale, et ne s'exécute qu'une fois", async () => {
    const bet = await createBet();
    expect(await finalize(bet)).toBe("DONE");
    const after = await read(bet.betId);
    expect(after).toMatchObject({ calculated_proba: 0.3, suggested_difficulty: 4, validated_difficulty: 4, initial_proba: 0.6, initial_difficulty: 2, final_proba: 0.3 });
    expect(after.final_proba_at).not.toBeNull();
    expect(await finalize(bet, 0.9, 1)).toBe("ALREADY");
    expect((await read(bet.betId)).calculated_proba).toBe(0.3);
  });

  it("deux appels simultanés : un seul écrit", async () => {
    const bet = await createBet();
    expect((await Promise.all([finalize(bet), finalize(bet, 0.5, 3)])).sort()).toEqual(["ALREADY", "DONE"]);
  });

  it("proba null : la valeur en vigueur devient définitive", async () => {
    const bet = await createBet();
    expect(await finalize(bet, null, null)).toBe("DONE");
    expect(await read(bet.betId)).toMatchObject({ calculated_proba: 0.6, validated_difficulty: 2, final_proba: 0.6 });
  });

  it("refuse avant le coup d'envoi, un pari résolu, ou modifié depuis la lecture", async () => {
    expect(await finalize(await createBet({ status: "SCHEDULED" }))).toBe("NOT_STARTED");
    expect(await finalize(await createBet({ tipoffInHours: 2 }))).toBe("NOT_STARTED");
    expect(await finalize(await createBet({ bet: { status: "WON" } }))).toBe("NOT_ELIGIBLE");
    const bet = await createBet();
    expect(await finalize({ ...bet, validatedAt: new Date().toISOString() })).toBe("CHANGED");
    expect((await read(bet.betId)).calculated_proba).toBe(0.6);
  });

  it("match reporté : nouveau calcul au vrai coup d'envoi", async () => {
    const bet = await createBet();
    expect(await finalize(bet)).toBe("DONE");
    await serviceClient.from("matches").update({ status: "SCHEDULED", scheduled_at: new Date(Date.now() + 24 * HOUR).toISOString() }).eq("id", bet.matchId);
    expect(await finalize(bet, 0.5, 3)).toBe("NOT_STARTED");
    await serviceClient.from("matches").update({ status: "IN_PROGRESS", scheduled_at: new Date().toISOString() }).eq("id", bet.matchId);
    expect(await finalize(bet, 0.5, 3)).toBe("DONE");
    expect(await read(bet.betId)).toMatchObject({ final_proba: 0.5, initial_proba: 0.6 });
  });

  it("difficulté fixée par un admin : jamais recalculée", async () => {
    const validated = await createBet({ bet: { validated_by_admin_id: user.id } });
    expect(await finalize(validated)).toBe("FIXED_BY_ADMIN");
    const overridden = await createBet();
    await serviceClient.from("bets").update({ validated_difficulty: 5 }).eq("id", overridden.betId);
    expect(await finalize(overridden)).toBe("FIXED_BY_ADMIN");
    const confirmed = await createBet();
    await serviceClient.from("bets").update({ validated_difficulty: 2, difficulty_fixed_by_admin: true }).eq("id", confirmed.betId);
    expect(await finalize(confirmed)).toBe("FIXED_BY_ADMIN");
    expect(await read(overridden.betId)).toMatchObject({ validated_difficulty: 5, calculated_proba: 0.6, difficulty_fixed_by_admin: true });
  });

  it("un joueur ne peut ni appeler la fonction, ni écrire les dates", async () => {
    const bet = await createBet();
    const { error } = await user.client.rpc("finalize_bet_proba", { p_bet_id: bet.betId, p_validated_at: bet.validatedAt, p_proba: 0.01, p_difficulty: 5 });
    expect(error).not.toBeNull();
    // Même une écriture du rôle de service hors de la fonction est ignorée.
    await serviceClient.from("bets").update({ initial_proba: 0.01, final_proba: 0.01, final_proba_at: new Date().toISOString() }).eq("id", bet.betId);
    expect(await read(bet.betId)).toMatchObject({ initial_proba: 0.6, final_proba: null, final_proba_at: null });
  });
});
