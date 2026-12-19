import fs from "node:fs";
import path from "node:path";
import { describe, it } from "vitest";
import { buildNightJournalFacts } from "../index";
import { sampleInput } from "../sampleView";
import { createNightJournalWriter } from "./index";

// ESSAI MANUEL (≈ 0,02 $), appel RÉEL à l'API Anthropic, hors base : nuit du 18/12
// anonymisée + le cas du 19/12 (Grosdrigo parie sur Dončić > 40 pts, 42 réalisés).
// Ni lecture ni écriture en base, plafond et journal de dépense simulés.
//   $env:JOURNAL_ESSAI_REEL = "1"; npx vitest run lib/nightJournal/writer/essai1912.manual.test.ts
const enabled = process.env.JOURNAL_ESSAI_REEL === "1" && !!process.env.ANTHROPIC_API_KEY;

describe.skipIf(!enabled)("essai réel 19/12 : prono bonus nommés (manuel)", () => {
  it("ligue + lot « Ma nuit »", async () => {
    const input = sampleInput("christmas-2026-12-18");
    const gen = input.players[0].id;
    input.bets = [
      ...input.bets.filter((b) => b.playerId !== gen),
      { playerId: gen, matchId: input.matches[0].id, description: "Doncic marque plus de 40 points", status: "WON", difficulty: 4, proba: 0.07, pointsAwarded: 12, resolutionReason: "Luka Dončić a marqué 42 points.", adminCorrected: false },
    ];
    const facts = buildNightJournalFacts(input);
    const writer = createNightJournalWriter({ deps: { spend: async () => 0, record: async () => true } });
    const league = await writer.writeLeague(facts, []);
    const ids = [gen, ...Object.keys(facts.joueurs).filter((k) => k !== gen && facts.joueurs[k].bonus.length).slice(0, 5)];
    const personal = await writer.writePersonal(facts, ids, []);
    const dir = path.resolve(__dirname, "../../../Cadrage/Fonctionnel/journal_nuit/essai_redacteur");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "sortie_2026-12-19_v4.json"), JSON.stringify({ rubriques: facts.rubriques.map((r) => r.categorie), league, personal }, null, 2));
  }, 300_000);
});
