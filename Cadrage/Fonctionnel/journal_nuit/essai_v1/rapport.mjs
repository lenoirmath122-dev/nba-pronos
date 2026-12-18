// Rapport du banc d'essai : results/rapport_aveugle.md (textes, modèles masqués)
// et results/mesures.md (chiffres par libellé). La clé est dans results/cle.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { results } = JSON.parse(fs.readFileSync(path.join(here, "results", "resultats.json"), "utf8"));
const labels = Object.keys(results).sort();
const nights = results[labels[0]].map((r) => r.nuit);

let blind = `# Journal de la nuit — banc d'essai, textes à l'aveugle\n\nMêmes faits, mêmes consignes. Note chaque version de 1 à 5 sur : ton (taquin/chambreur), drôlerie, fidélité, variété. Ne pas ouvrir \`cle.json\` avant d'avoir noté.\n`;
for (const nuit of nights) {
  blind += `\n---\n\n## Nuit ${nuit}\n`;
  for (const l of labels) {
    const r = results[l].find((x) => x.nuit === nuit);
    blind += `\n### Version ${l} — La nuit de la ligue\n\n`;
    if (!r.league.ok) blind += `_Échec : ${r.league.attempts.map((a) => a.error).join(" / ")}_\n`;
    else {
      const d = r.league.data;
      blind += `**${d.titre}**\n\n_${d.chapeau}_\n\n${d.intro}\n`;
      for (const s of d.rubriques) blind += `\n**${s.surtitre} — ${s.titre}**\n\n${s.texte} ${s.chute}\n`;
      blind += `\n${d.bilan}\n`;
    }
    blind += `\n### Version ${l} — Ma nuit (${r.batch.length} joueurs)\n`;
    if (!r.perso.ok) blind += `\n_Échec : ${r.perso.attempts.map((a) => a.error).join(" / ")}_\n`;
    else for (const e of r.perso.data.editions) {
      const scen = r.batch.find((b) => b.startsWith(e.joueur)) ?? e.joueur;
      blind += `\n**${scen} — ${e.titre}**\n\n_${e.chapeau}_ ${e.intro} ${e.chute}\n`;
    }
  }
}
fs.writeFileSync(path.join(here, "results", "rapport_aveugle.md"), blind);

let m = `# Journal de la nuit — mesures par version\n\n| Version | Appels réussis | Relances | Latence moy. | Tokens entrée / sortie | Coût estimé (tarif payant) | Chiffres absents des faits | Nombres en lettres absents | Codes étrangers | Vocabulaire interdit | Mots ligue (moy.) | Similarité intra-lot Ma nuit |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
for (const l of labels) {
  const calls = results[l].flatMap((r) => [r.league, r.perso]);
  const attempts = calls.flatMap((c) => c.attempts);
  const ok = calls.filter((c) => c.ok).length;
  const lat = Math.round(attempts.reduce((s, a) => s + (a.latencyMs ?? 0), 0) / attempts.length / 1000);
  const tin = attempts.reduce((s, a) => s + (a.usage?.input ?? 0), 0);
  const tout = attempts.reduce((s, a) => s + (a.usage?.output ?? 0), 0);
  const cost = attempts.reduce((s, a) => s + (a.costUsd ?? 0), 0);
  const audits = results[l].flatMap((r) => [r.leagueAudit, ...(r.persoAudits ?? [])]).filter(Boolean);
  const nums = audits.flatMap((a) => a.chiffres_inconnus);
  const wnums = audits.flatMap((a) => a.nombres_en_lettres_inconnus);
  const codes = audits.flatMap((a) => a.codes_etrangers);
  const forb = audits.flatMap((a) => a.vocabulaire_interdit);
  const words = results[l].filter((r) => r.leagueAudit).map((r) => r.leagueAudit.mots);
  const sim = results[l].map((r) => r.intraLot).filter((x) => x !== null);
  m += `| ${l} | ${ok}/${calls.length} | ${attempts.length - calls.length} | ${lat} s | ${tin} / ${tout} | ${cost.toFixed(3)} $ | ${nums.length ? nums.join(", ") : "0"} | ${wnums.length ? wnums.join(", ") : "0"} | ${codes.length ? codes.join(", ") : "0"} | ${forb.length ? forb.join(", ") : "0"} | ${words.length ? Math.round(words.reduce((a, b) => a + b, 0) / words.length) : "-"} | ${sim.length ? sim.map((x) => `${x} %`).join(" / ") : "-"} |\n`;
}
m += `\nCoût estimé : tokens × tarif payant public au 18/12/2026 (0 pour les modèles gratuits dont le tarif payant n'est pas relevé). Les « chiffres absents » sont des signaux à relire (un « 2 » de « 2 matchs » peut être légitime), pas des erreurs certaines.\n`;
fs.writeFileSync(path.join(here, "results", "mesures.md"), m);
console.log(m);
