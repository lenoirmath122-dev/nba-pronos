// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BracketFillData } from "@/lib/queries/bracket-fill";
import { GuestBracketReplay } from "./GuestBracketReplay";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/actions/bracket-fill", () => ({ saveBracketPick: save }));

const KEY = "pb.bracketDraft.v1:po";
const PICKS = { a: "BOS", b: "NYK", c: "BOS" };
const draft = () => JSON.parse(window.localStorage.getItem(KEY) ?? "null");

function dataWith(saved: Record<string, string>): BracketFillData {
  const series = (id: string) => ({ seriesId: id, myPick: { winnerTeamId: saved[id] ?? null, scoreFormat: null } });
  return {
    rounds: [
      { key: "ROUND_1", label: "", series: [series("a"), series("b")] },
      { key: "CONF_SEMIS", label: "", series: [series("c")] },
    ],
  } as unknown as BracketFillData;
}

function show(saved: Record<string, string>, requested: boolean) {
  const busy = vi.fn();
  render(
    <StrictMode>
      <GuestBracketReplay data={dataWith(saved)} competitionId="po" requested={requested} onBusyChange={busy} />
    </StrictMode>
  );
  return busy;
}

beforeEach(() => {
  save.mockReset().mockResolvedValue({ success: true });
  window.localStorage.setItem(
    KEY,
    JSON.stringify({ competitionId: "po", picks: PICKS, scores: { a: "4-2" }, updatedAt: Date.now() })
  );
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("reprise du bracket invité", () => {
  it("retour de Valider : enregistre tout une fois, dans l'ordre, puis efface le brouillon", async () => {
    const busy = show({}, true);
    await screen.findByText(/Tes choix sont enregistrés/);
    expect(save.mock.calls.map(([p]) => p)).toEqual([
      { seriesId: "a", winnerTeamId: "BOS", scoreFormat: "4-2" },
      { seriesId: "b", winnerTeamId: "NYK", scoreFormat: null },
      { seriesId: "c", winnerTeamId: "BOS", scoreFormat: null },
    ]);
    expect(draft()).toBeNull();
    expect(busy.mock.calls).toEqual([[true], [false]]);
  });

  it("connecté autrement : demande avant d'enregistrer", async () => {
    show({}, false);
    const button = await screen.findByRole("button", { name: "Reprendre ces choix" });
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText(/Tes choix sont enregistrés/);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("connecté autrement : « Les effacer » n'enregistre rien", async () => {
    show({}, false);
    fireEvent.click(await screen.findByRole("button", { name: "Les effacer" }));
    expect(draft()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("coupure réseau : le brouillon reste, Réessayer termine", async () => {
    save.mockResolvedValueOnce({ success: true }).mockRejectedValueOnce(new Error("réseau"));
    const busy = show({}, true);
    const retry = await screen.findByRole("button", { name: "Réessayer" });
    expect(draft().picks).toEqual(PICKS);
    expect(busy).toHaveBeenLastCalledWith(false);
    fireEvent.click(retry);
    await screen.findByText(/Tes choix sont enregistrés/);
    expect(draft()).toBeNull();
  });

  it("page fermée au milieu : à la réouverture, seuls les choix manquants partent", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...draft(), replayStarted: true }));
    show({ a: "BOS" }, false);
    await screen.findByText(/Tes choix sont enregistrés/);
    expect(save.mock.calls.map(([p]) => p.seriesId)).toEqual(["b", "c"]);
  });

  it("un choix refusé n'empêche pas les autres et ne fait rien perdre", async () => {
    save.mockResolvedValueOnce({ success: false, error: "non" });
    show({}, true);
    await screen.findByRole("button", { name: "Réessayer" });
    expect(save).toHaveBeenCalledTimes(3);
    expect(draft().picks).toEqual(PICKS);
  });

  it("compte qui a déjà son bracket : gardé, même si un choix est identique", async () => {
    show({ a: "BOS" }, true);
    await screen.findByText(/Tu avais déjà un bracket/);
    await waitFor(() => expect(draft()).toBeNull());
    expect(save).not.toHaveBeenCalled();
  });
});
