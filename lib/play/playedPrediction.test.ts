import { describe, expect, it } from "vitest";
import { isPlayedPrediction } from "./playedPrediction";

describe("prono joué, pour les rappels", () => {
  it("validé ou brouillon complet : oui ; brouillon partiel : non", () => {
    expect(isPlayedPrediction({ status: "VALIDATED" })).toBe(true);
    expect(isPlayedPrediction({ status: "DRAFT", predicted_winner_team_id: "a", predicted_margin: 4 })).toBe(true);
    expect(isPlayedPrediction({ status: "DRAFT", predicted_winner_team_id: "a", predicted_margin: null })).toBe(false);
    expect(isPlayedPrediction({ status: "DRAFT", predicted_winner_team_id: null, predicted_margin: null })).toBe(false);
  });
});
