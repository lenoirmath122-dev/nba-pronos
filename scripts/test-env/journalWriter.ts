import { templateLeagueArticle, templatePersonalEditorial, tokenizeLabels } from "@/lib/nightJournal/compose";
import type { NightJournalWriter, WriterLog } from "@/lib/nightJournal/content";
import type { NightJournalFacts } from "@/lib/nightJournal/types";

// Rédacteur du Journal pour la version de test : aucun appel à l'IA. Part des
// gabarits de l'appli (chiffres toujours exacts) et y met le ton du vrai Journal.

const LOG: WriterLog = { provider: "test", model: "textes-fictifs", promptVersion: "test-v1", calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, latencyMs: 0, fallbacks: 0, warnings: [] };

const CHUTES: Record<string, string> = {
  mvp_de_la_nuit: "La couronne est belle, mais elle se remet en jeu dès la prochaine nuit.",
  coup_de_genie: "Le genre de prono qu'on raconte encore au petit-déjeuner.",
  salle_des_brancards: "Un café, un pansement, et on revalide avant ce soir.",
  le_presque: "Il a manqué un rebond du destin.",
  zone_maino: "On ne juge pas, on admire le courage.",
  le_troupeau: "Quand tout le monde part du même côté, le ballon va souvent de l'autre.",
  le_devin_de_l_ecart: "À ce niveau de précision, on commence à poser des questions.",
};

export function createTestJournalWriter(thomasId: string): NightJournalWriter {
  return {
    async writeLeague(facts: NightJournalFacts) {
      const article = templateLeagueArticle(facts);
      const serre = [...facts.collectif.matchs].sort((a, b) => a.ecart - b.ecart)[0];
      article.titre = "Deux points, une nuit blanche";
      article.chapeau = `${serre.score} : le match le plus serré de la nuit a retourné le classement.`;
      article.intro = `${facts.collectif.matchs.length} matchs au programme et une ligue qui s'est couchée confiante. ${serre.vainqueur} a gagné de ${serre.ecart} points, et au réveil les certitudes avaient pris l'eau. ${facts.collectif.pronosValides} pronos étaient en jeu, voici qui a bien dormi.`;
      article.sections = article.sections.map((s) => ({ ...s, chute: CHUTES[s.categorie] ?? s.chute }));
      return { article, log: LOG };
    },
    async writePersonal(facts, userIds) {
      const editions = Object.fromEntries(userIds.map((id) => [id, templatePersonalEditorial(facts, id)]));
      const me = facts.joueurs[thomasId];
      if (me && editions[thomasId]) {
        const gagne = me.bonus.find((b) => b.statut === "réussi");
        editions[thomasId] = {
          ...editions[thomasId],
          titre: "Boston t'a trahi, pas le reste",
          chapeau: `${me.bonsVainqueurs.bons} bons vainqueurs sur ${me.bonsVainqueurs.total} et ${me.points} points au réveil.`,
          intro: tokenizeLabels(
            `Tu avais mis Boston de 7, New York a répondu de 2. Tu te rattrapes ailleurs${gagne ? `, avec en prime ton bonus « ${gagne.enonce} » (+${gagne.points} points)` : ""}. ${editions[thomasId].intro.split(". ").slice(-1)[0]}`,
            facts,
          ),
        };
      }
      return { editions, log: LOG };
    },
  };
}
