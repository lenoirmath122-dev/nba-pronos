import fs from "node:fs";
import path from "node:path";
import { describe, it } from "vitest";
import { buildNightJournalFacts } from "../index";
import { sampleInput } from "../sampleView";
import { createNightJournalWriter } from "./index";

// ESSAI MANUEL, un appel RÉEL à l'API Anthropic (≈ 0,01 $). Ignoré par défaut :
// ne tourne que si JOURNAL_ESSAI_REEL=1 ET ANTHROPIC_API_KEY sont définis.
// À NE LANCER QU'AVEC L'ACCORD DE MATHIEU. Nuit du 18/12 anonymisée (« Joueur NN »),
// ni base ni journal de dépense (plafond et journal simulés), sortie écrite dans
// Cadrage/Fonctionnel/journal_nuit/essai_redacteur/ pour relecture.
//
//   $env:JOURNAL_ESSAI_REEL = "1"; $env:ANTHROPIC_API_KEY = "<clé>"
//   npx vitest run lib/nightJournal/writer/essai.manual.test.ts

const enabled = process.env.JOURNAL_ESSAI_REEL === "1" && !!process.env.ANTHROPIC_API_KEY;

describe.skipIf(!enabled)("essai réel du rédacteur (manuel)", () => {
  it("nuit du 18/12 anonymisée : ligue + un lot de 8 joueurs", async () => {
    const facts = buildNightJournalFacts(sampleInput("christmas-2026-12-18"));
    const writer = createNightJournalWriter({ deps: { spend: async () => 0, record: async () => true } });
    const league = await writer.writeLeague(facts, []);
    const ids = Object.keys(facts.joueurs).slice(0, 8);
    const personal = await writer.writePersonal(facts, ids, []);
    const dir = path.resolve(__dirname, "../../../Cadrage/Fonctionnel/journal_nuit/essai_redacteur");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "sortie_2026-12-18.json"), JSON.stringify({ league, personal }, null, 2));
    console.log(JSON.stringify({ ligue: league.log, perso: personal.log }, null, 2));
  }, 300_000);
});
