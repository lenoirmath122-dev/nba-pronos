import type { NightFacts, PlayerNight, Rubrique } from "./types";

// Gabarits de repli (sans IA) : titre, chapeau, intro, chute. Tutoiement pour
// « Ma nuit ». « Pari » est permis (décision du 18/12/2026) ; aucun vocabulaire
// d'argent réel (euros, cagnotte...). Tous les chiffres viennent des faits.

export type Texte = { titre: string; chapeau: string; intro: string; chute: string };

const pts = (n: number) => `${n} point${Math.abs(n) > 1 ? "s" : ""}`;
const places = (n: number) => `${n} place${n > 1 ? "s" : ""}`;
export const ordinal = (n: number) => (n === 1 ? "1re" : `${n}e`);

function rangPhrase(p: PlayerNight): string {
  if (!p.rang) return "";
  const eq = p.rang.exAequo ? " ex aequo" : "";
  const rang = `${ordinal(p.rang.rang)} place${eq}`;
  if (p.premierClassement) return `Premier classement de la compétition : tu entres directement en ${rang}, avec ${pts(p.rang.total)}.`;
  if (p.evolution == null) return `Tu es ${rang} avec ${pts(p.rang.total)}.`;
  if (p.evolution > 0) return `Tu gagnes ${places(p.evolution)} et te retrouves en ${rang}, avec ${pts(p.rang.total)}.`;
  if (p.evolution < 0) return `Tu perds ${places(-p.evolution)} et tombes en ${rang}, avec ${pts(p.rang.total)}.`;
  return `Tu gardes ta ${rang}, avec ${pts(p.rang.total)}.`;
}

function chuteRang(p: PlayerNight, prochain: string | null): string {
  const suite = prochain ? ` Prochain rendez-vous : ${prochain}.` : "";
  if (!p.rang) return `À demain.${suite}`;
  if (p.rang.rang === 1) return `Tu mènes la danse : à toi de la garder.${suite}`;
  if (p.retardSurDevant > 0) return `Le joueur devant toi est à ${pts(p.retardSurDevant)}, le leader à ${pts(p.retardSurLeader)}.${suite}`;
  return `À demain.${suite}`;
}

export function personalTemplate(p: PlayerNight, facts: Pick<NightFacts, "collectif">): Texte {
  const prochain = facts.collectif.prochainMatch?.libelle ?? null;
  const n = p.pronos.length;
  const { bons } = p.bonsVainqueurs;
  const rang = rangPhrase(p);
  const chute = chuteRang(p, prochain);
  const bonusOk = p.bonus.filter((b) => b.statut === "réussi");
  switch (p.scenario) {
    case "aucun_prono":
      return {
        titre: "Une nuit blanche… de pronos",
        chapeau: "Tu n'as rien joué cette nuit.",
        intro: `Aucun prono de ta part sur la dernière nuit : ${pts(0)} au compteur. ${rang}`.trim(),
        chute: `Les matchs reviennent vite, reviens avec eux.${prochain ? ` Prochain rendez-vous : ${prochain}.` : ""}`,
      };
    case "bonus_seul":
      return {
        titre: "Un pari, pas un prono",
        chapeau: `Tu as joué uniquement le bonus : ${pts(p.points)}.`,
        intro: `Pas de prono de match cette nuit, mais ton pari a rapporté ${pts(p.points)}. ${rang}`.trim(),
        chute,
      };
    case "zero_point":
      return {
        titre: "Une nuit à oublier",
        chapeau: "Aucun point ramené cette nuit.",
        intro: `${bons} bon${bons > 1 ? "s" : ""} vainqueur${bons > 1 ? "s" : ""} sur ${n} et ${pts(0)} au total. ${rang}`.trim(),
        chute,
      };
    case "sauve_par_le_bonus":
      return {
        titre: "Sauvé par le bonus",
        chapeau: `Aucun bon vainqueur, mais ${pts(p.points)} grâce au bonus.`,
        intro: `Tes pronos de match n'ont rien donné (0 sur ${n}), mais ton bonus « ${bonusOk[0].enonce} » a sauvé ta nuit : ${pts(p.points)}. ${rang}`.trim(),
        chute,
      };
    case "ecart_exact": {
      const ex = p.pronos.find((x) => x.ecartExact)!;
      return {
        titre: "Tu as vu l'écart",
        chapeau: `Écart exact sur ${ex.match} : ${pts(p.points)} cette nuit.`,
        intro: `Tu avais prévu ${ex.ecartPrevu} points d'écart et c'est exactement ce qui s'est passé. ${bons} bon${bons > 1 ? "s" : ""} vainqueur${bons > 1 ? "s" : ""} sur ${n}. ${rang}`.trim(),
        chute,
      };
    }
    case "sans_faute":
      return {
        titre: "Sans faute",
        chapeau: `Tous tes pronos et tous tes bonus sont passés : ${pts(p.points)}.`,
        intro: `${bons} bon${bons > 1 ? "s" : ""} vainqueur${bons > 1 ? "s" : ""} sur ${n} et ${bonusOk.length} bonus réussi${bonusOk.length > 1 ? "s" : ""}. ${rang}`.trim(),
        chute,
      };
    case "bon_vainqueur":
      return {
        titre: "Les bons vainqueurs",
        chapeau: `${bons} sur ${n} : ${pts(p.points)} cette nuit.`,
        intro: `Tu as trouvé tous les vainqueurs. ${rang}`.trim(),
        chute,
      };
    case "nuit_mitigee":
      return {
        titre: "Une nuit en demi-teinte",
        chapeau: `${bons} bon${bons > 1 ? "s" : ""} vainqueur${bons > 1 ? "s" : ""} sur ${n} : ${pts(p.points)}.`,
        intro: `Des bonnes pioches, des ratés. ${rang}`.trim(),
        chute,
      };
  }
}

export function rubriqueTemplate(r: Rubrique, facts: NightFacts): Texte {
  const nom = (id: string) => facts.joueurs[id]?.label ?? "un joueur";
  const noms = r.joueurs.map(nom).join(" et ");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- faits typés par catégorie dans select.ts
  const f = r.faits as Record<string, any>;
  switch (r.categorie) {
    case "mvp_de_la_nuit":
      return {
        titre: "MVP de la nuit",
        chapeau: `${noms} : ${pts(f.pointsNuit)}.`,
        intro: `${noms} ${r.joueurs.length > 1 ? "se partagent" : "prend"} la tête de la nuit avec ${pts(f.pointsNuit)}.`,
        chute: "La couronne se joue chaque soir.",
      };
    case "coup_de_genie":
      return {
        titre: "Coup de génie",
        chapeau: `${noms} : « ${f.bonus.enonce} ».`,
        intro: `${noms} a réussi son bonus « ${f.bonus.enonce} » : ${pts(f.bonus.points)}.`,
        chute: "Tout le monde n'ose pas.",
      };
    case "salle_des_brancards":
      return {
        titre: "Salle des brancards",
        chapeau: `${noms} : aucun bon vainqueur, ${pts(f.pointsNuit)}.`,
        intro: `${noms} n'a trouvé aucun vainqueur cette nuit.`,
        chute: "On se relève et on repart.",
      };
    case "le_presque":
      return {
        titre: "Le presque",
        chapeau: `${noms} est passé tout près.`,
        intro: f.bonus
          ? `${noms} a raté « ${f.bonus.enonce} » de très peu (${f.presque.detail}).`
          : `${noms} a trouvé le vainqueur à un point d'écart près.`,
        chute: "Un souffle de plus et c'était bon.",
      };
    case "zone_maino":
      return {
        titre: "Zone Maino",
        chapeau: `${noms} : un pari à ${f.chanceEstimee}.`,
        intro: `${noms} a tenté « ${f.bonus.enonce} » : ${f.bonus.statut}.`,
        chute: "L'audace a un prix, ou pas.",
      };
    case "le_troupeau":
      return {
        titre: "Le troupeau",
        chapeau: "Comment la ligue a voté.",
        intro: (f.repartition as { match: string; choix: { abbr: string; n: number }[]; sur: number }[])
          .map((m) => `${m.match} : ${m.choix.map((c) => `${c.n} sur ${m.sur} pour ${c.abbr}`).join(", ")}`)
          .join(" ; "),
        chute: "Le nombre ne fait pas toujours raison.",
      };
    case "le_combo":
      return {
        titre: f.nom,
        chapeau: f.joueursRecompenses > 1 ? `${f.joueursRecompenses} joueurs se partagent ${pts(f.pointsDistribues)}` : `Un joueur récompensé : ${pts(f.pointsDistribues)}`,
        intro: `${f.joueursRecompenses} joueur${f.joueursRecompenses > 1 ? "s" : ""} récompensé${f.joueursRecompenses > 1 ? "s" : ""}.${(f.meilleurs as { joueur: string; pointsDuCombo: number }[]).map((x) => ` ${nom(x.joueur)} : ${pts(x.pointsDuCombo)}.`).join("")}`,
        chute: "Des points en plus de ceux des pronos.",
      };
    case "le_match": {
      const lines = f.feuilleDeMatchNba as { joueur: string; points: number; rebonds: number; passes: number }[];
      const paris = f.paris as { joueur: string; enonce: string; statut: string }[];
      const vote = f.voteDeLaLigue as { choix: { abbr: string; n: number }[]; sur: number };
      return {
        titre: f.score,
        chapeau: `Victoire : ${f.vainqueur}, ${pts(f.ecart)} d'écart`,
        // Un paragraphe par pari : les joueurs de la ligue se repèrent d'un coup d'œil.
        intro: [
          [
            `${f.score}${f.prolongation ? " après prolongation" : ""}.`,
            ...[...lines].sort((a, b) => b.points - a.points).slice(0, 2).map((l) => `${l.joueur} : ${l.points} points, ${l.rebonds} rebonds, ${l.passes} passes.`),
          ].join(" "),
          ...paris.map((p) => `${nom(p.joueur)} avait parié « ${p.enonce} » : ${p.statut}.`),
        ].join("\n\n"),
        chute: vote.sur ? `Le vote de la ligue : ${vote.choix.map((c) => `${c.n} sur ${vote.sur} pour ${c.abbr}`).join(", ")}.` : "",
      };
    }
    case "le_devin_de_l_ecart":
      return {
        titre: "Le devin de l'écart",
        chapeau: `${noms} : écart exact.`,
        intro: `${noms} ${r.joueurs.length > 1 ? "ont" : "a"} trouvé l'écart exact.`,
        chute: "Du travail d'orfèvre.",
      };
  }
}

export function leagueTemplate(facts: NightFacts, rubriques: Rubrique[]): Texte {
  const c = facts.collectif;
  const mvp = rubriques.find((r) => r.categorie === "mvp_de_la_nuit");
  const noms = mvp?.joueurs.map((id) => facts.joueurs[id]?.label).join(" et ");
  const scores = c.matchs.map((m) => m.score).join(" ; ");
  return {
    titre: `La nuit de la ligue : ${facts.competition.label}`,
    chapeau: `${c.participants} joueur${c.participants > 1 ? "s" : ""}, ${c.pronosValides} prono${c.pronosValides > 1 ? "s" : ""} et ${c.bonusReussis} bonus réussi${c.bonusReussis > 1 ? "s" : ""} sur ${c.bonusTranches}.`,
    intro: `${scores || "Aucun match"}.${noms ? ` ${noms} sort du lot.` : ""}`,
    chute: c.prochainMatch ? `Prochain rendez-vous : ${c.prochainMatch.libelle}.` : "À demain.",
  };
}
