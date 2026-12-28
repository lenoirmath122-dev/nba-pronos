import { readCompetitionAnnouncements } from "@/lib/announcements/read";
import { dailyRulesText } from "@/lib/competitions/dailyRulesText";
import type { CompetitionSettingsRow } from "@/lib/competitions/settings";
import { personalBetsEnabled } from "@/lib/competitions/personalBets";
import { getServerClient } from "@/lib/supabase/server";
import { ScreenShell } from "@/components/nav/ScreenShell";
import { BackButton } from "@/components/ui/BackButton";
import { BracketBaremeContent } from "@/components/regles/BracketBaremeContent";
import { MatchBaremeGrid } from "@/components/regles/MatchBaremeGrid";
import { BetDifficulteGrid } from "@/components/regles/BetDifficulteGrid";
import { RankingTiebreakList } from "@/components/regles/RankingTiebreakList";
import styles from "./page.module.css";
import { pageMetadata } from "@/lib/seo";
import Link from "next/link";
import { ReplayTourButton } from "@/components/tour/ReplayTourButton";
import { XMAS_COMBO_SLOT_INDEX, XMAS_COMBO_TIERS, formatMultiplier } from "@/lib/scoring/xmasCombo";
import { isNbaCupGameOpen, isNbaCupPrizeVisible } from "@/lib/competitions/nbaCupPrize";

// Règles — route physique UNIQUE, hors des route groups (public)/(app),
// même patron que /leaderboard et /bracket (T6a §3.2/§8.1) : visiteur ou
// joueur connecté, contenu identique (page statique, pas de RLS à
// respecter ici). Contenu sourcé sur les décisions ACTÉES/le code réel
// (SPEC_TECHNIQUE_SCORING_V0_1.md T5, figé ; decisions_0.2.x ; lib/queries,
// lib/labels), pas sur les 1ers documents de cadrage (beaucoup de "à
// préciser plus tard" dans le résumé initial, depuis tranchés autrement).
export const metadata = pageMetadata({
  title: "Règles du jeu",
  path: "/regles",
  description: "Bracket, pronostics de matchs et pronos perso entre amis : comment marquer des points sur Panier Ballon, sans argent réel.",
});

export default async function ReglesPage() {
  const supabase = await getServerClient();
  const [
    {
      data: { user },
    },
    { data: activeCompetition },
  ] = await Promise.all([
    supabase.auth.getUser(),
    // competitions_select est ouverte aux visiteurs (RLS using true) : la
    // section « Match du jour » ne s'affiche que quand cette compétition est
    // active (cadrage §8.1), les autres sections décrivent le jeu en général.
    supabase.from("competitions").select("*").eq("status", "ACTIVE").maybeSingle<CompetitionSettingsRow & { id: string; type: string; name: string }>(),
  ]);
  const isDailyMatch = activeCompetition?.type === "DAILY_MATCH";
  const personalBets = await personalBetsEnabled();
  // Combo de Noël : expliqué seulement si la compétition active a la journée du
  // 25/12 (Christmas Cup) ; series est en lecture ouverte comme competitions.
  let hasXmasCombo = false;
  if (isDailyMatch && activeCompetition) {
    const { data: xmasSeries } = await supabase
      .from("series")
      .select("id")
      .eq("competition_id", activeCompetition.id)
      .eq("round", "DAILY")
      .eq("slot_index", XMAS_COMBO_SLOT_INDEX)
      .maybeSingle<{ id: string }>();
    hasXmasCombo = Boolean(xmasSeries);
  }

  // Présentation saisie dans l'admin (compétitions créées avec le parcours).
  const announcements = activeCompetition ? await readCompetitionAnnouncements(activeCompetition.id) : null;
  const presentation =
    announcements?.status === "ok" ? (announcements.content?.presentation.trim() ?? "") : "";

  let dailyText: [string, string] | null = null;
  if (isDailyMatch && activeCompetition && !hasXmasCombo) {
    const count = (table: "series" | "matches") =>
      supabase.from(table).select("id", { count: "exact", head: true }).eq("competition_id", activeCompetition.id);
    const [series, matches] = await Promise.all([count("series"), count("matches")]);
    dailyText = dailyRulesText(activeCompetition, (matches.count ?? 0) > (series.count ?? 0));
  }

  return (
    <ScreenShell authenticated={user !== null}>
      <div className={`${styles.page} photo-page`}>
        <div className={`${styles.header} glass-card`}>
          <BackButton />
          <p className={styles.title}>Règles du jeu</p>
          <p className={styles.intro}>
            {isDailyMatch
              ? personalBets
                ? "Matchs NBA entre amis : pronostics et pronos perso, réunis dans un seul classement."
                : "Matchs NBA entre amis : pronostique chaque soir et grimpe au classement."
              : "Playoffs NBA entre amis : 3 façons de marquer des points, réunies dans un seul classement."}
          </p>
          <p className={styles.intro}>Jeu gratuit, sans achat et sans argent à miser.</p>
          <ReplayTourButton className={styles.replay} />
        </div>

        {presentation && activeCompetition && (
          <section id="presentation" className={`${styles.section} glass-card`} aria-label={activeCompetition.name}>
            <h2 className={styles.sectionTitle}>{activeCompetition.name}</h2>
            <p className={styles.body} style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
              {presentation}
            </p>
          </section>
        )}

        {/* Lots NBA Cup : masqués dès qu'une compétition Match du jour est
            active (Christmas Cup), pour ne pas laisser croire qu'elle a des lots. */}
        {!isDailyMatch && isNbaCupGameOpen() && (
          <section id="nba-cup-lots" className={`${styles.section} glass-card`} aria-label="NBA Cup : deux cartes cadeaux à gagner">
            <h2 className={styles.sectionTitle}>NBA Cup : deux cartes cadeaux à gagner</h2>
            <p className={styles.body}>
              Meilleur bracket : une carte cadeau Decathlon de 50 € pour le bracket qui marque le plus de points,
              à remplir avant le coup d&apos;envoi du premier quart de finale, le 04/12/2026 (heure de Paris).
            </p>
            <p className={styles.body}>
              Meilleur pronostiqueur des matchs de la Cup : une carte cadeau Decathlon de 50 € pour le plus de
              points sur les pronos de matchs, du premier quart de finale à la finale.
            </p>
            <p className={styles.body}>Gratuit, sans achat, dès 15 ans, en France, Belgique ou Suisse.</p>
            <Link href="/reglement-nba-cup" className={styles.prizeLink}>
              Lire le règlement du jeu
            </Link>
          </section>
        )}

        {!isDailyMatch && !isNbaCupGameOpen() && isNbaCupPrizeVisible() && (
          <section id="nba-cup-lots" className={`${styles.section} glass-card`} aria-label="NBA Cup : jeu terminé">
            <h2 className={styles.sectionTitle}>NBA Cup : le jeu des cartes cadeaux est terminé</h2>
            <Link href="/reglement-nba-cup" className={styles.prizeLink}>
              Lire le règlement du jeu
            </Link>
          </section>
        )}

        {isDailyMatch && (
          <section id="match-du-jour" className={`${styles.section} glass-card`} aria-label="Match du jour">
            <h2 className={styles.sectionTitle}>Match du jour</h2>
            {hasXmasCombo ? (
              <>
                <p className={styles.body}>
                  Christmas Cup, du 17 au 25/12 : un match NBA choisi par l&apos;équipe chaque soir du 17
                  au 23/12, pas de match le 24, puis les cinq matchs du jour de Noël. Les points
                  s&apos;additionnent dans un classement qui repart de zéro, et tu peux t&apos;inscrire
                  jusqu&apos;au 25.
                </p>
                <p className={styles.body}>
                  Tous les matchs sont déjà visibles : rien ne t&apos;oblige à venir tous les jours, tu
                  peux les pronostiquer d&apos;un coup, quand ça t&apos;arrange, tant que leur coup
                  d&apos;envoi n&apos;est pas passé.
                </p>
              </>
            ) : (
              dailyText?.map((paragraph) => (
                <p key={paragraph} className={styles.body}>
                  {paragraph}
                </p>
              ))
            )}
            <p className={styles.body}>
              Les matchs NBA sont rattachés à leur jour à New York, mais joués à l&apos;heure de Paris.
              Exemple : le match du 20/10 démarre à 19h30 à New York, soit 01h30 à Paris — dans la nuit du 20
              au 21. La carte du match l&apos;indique : « Match du 20/10 », puis l&apos;heure de Paris.
            </p>
            <p className={styles.body}>
              Le pronostic (vainqueur et écart) fonctionne comme d&apos;habitude et se verrouille au coup
              d&apos;envoi. Il n&apos;y a pas de bracket.
              {personalBets && " Pas de prono perso sur une série : tu peux en proposer un seul par match, au barème réduit (voir Pronos personnalisés)."}
            </p>
          </section>
        )}

        {hasXmasCombo && (
          <section id="combo-de-noel" className={`${styles.section} glass-card`} aria-label="Combo de Noël">
            <h2 className={styles.sectionTitle}>Combo de Noël</h2>
            <p className={styles.body}>
              Le 25/12, cinq matchs NBA sont à pronostiquer. Plus tu trouves de bons vainqueurs parmi les
              matchs du 25 que tu as pronostiqués, plus tes points de cette journée sont multipliés. Pas
              besoin de jouer les cinq.
            </p>
            <ul className={styles.list}>
              {XMAS_COMBO_TIERS.map((tier) => (
                <li key={tier.goodWinners} className={styles.listItem}>
                  {tier.goodWinners} bon{tier.goodWinners > 1 ? "s" : ""} vainqueur{tier.goodWinners > 1 ? "s" : ""} : {formatMultiplier(tier.multiplier)}
                </li>
              ))}
            </ul>
            <p className={styles.body}>
              Le bonus vaut (multiplicateur − 1) × les points de tes pronos du 25/12 (vainqueur et écart),
              arrondi à l&apos;entier. Exemple : 4 bons vainqueurs et 60 points sur la journée, c&apos;est
              x1,5 donc +30 points.{personalBets && " Les pronos perso ne sont pas multipliés."} Le combo est calculé quand
              les cinq matchs sont terminés et apparaît sous le nom « Combo de Noël » dans tes résultats
              et au classement.
            </p>
          </section>
        )}

        {!isDailyMatch && (
        <section className={`${styles.section} glass-card`} aria-label="Bracket">
          <h2 className={styles.sectionTitle}>Bracket</h2>
          <p className={styles.body}>
            En début de compétition, choisis le vainqueur et le score exact (4-0, 4-1, 4-2 ou 4-3) de chaque
            série, sur les 4 tours des playoffs. Le champion NBA n&apos;est pas choisi à part : il est déduit
            automatiquement du vainqueur de la finale.
          </p>
          <p className={styles.body}>
            Modifiable jusqu&apos;à la date limite (le 1ᵉʳ match des playoffs) — même après une première
            validation. Les points du bracket sont totalement indépendants des pronostics de matchs : un
            mauvais bracket ne pénalise jamais tes pronos, et inversement.
          </p>
          <BracketBaremeContent />
        </section>
        )}

        <section className={`${styles.section} glass-card`} aria-label="Pronostics de matchs">
          <h2 className={styles.sectionTitle}>Pronostics de matchs</h2>
          <p className={styles.body}>
            Pour chaque match, pronostique le vainqueur et l&apos;écart de points. Le pronostic se verrouille
            à l&apos;heure exacte du coup d&apos;envoi.
          </p>
          <p className={styles.body}>
            Un pronostic validé est définitif : tu ne peux plus le modifier. Sans validation, un brouillon
            complet (vainqueur et écart) compte quand même au coup d&apos;envoi.
          </p>
          <p className={styles.body}>
            Tant que tu n&apos;as pas validé ton pronostic pour un match, tu ne vois pas ceux déjà validés par
            les autres joueurs — valider le tien débloque leur vue, pour éviter de s&apos;inspirer des choix
            des autres avant de s&apos;engager. Une fois le match verrouillé, tous les pronostics deviennent
            publics.
          </p>
          <p className={styles.body}>
            Après le coup d&apos;envoi, tu peux demander à un admin de corriger ton pronostic depuis
            « Résultats », uniquement pour une erreur technique de l&apos;application (prono mal enregistré,
            score erroné), jamais pour changer d&apos;avis. L&apos;admin garde la décision.
          </p>
          <p className={styles.baremeLabel}>Barème par match</p>
          <MatchBaremeGrid daily={isDailyMatch} />
        </section>

        {personalBets && (
        <>
        <section className={`${styles.section} glass-card`} aria-label="Pronos personnalisés">
          <h2 className={styles.sectionTitle}>Pronos personnalisés</h2>
          <p className={styles.body}>
            {isDailyMatch
              ? "Propose ton propre prono sur un match : un seul par match (ex. « Tatum marque plus de 30 points »)."
              : "Propose tes propres pronos sur une série en cours : un prono « série » (ex. « la série ira à 7 matchs ») et jusqu'à 3 pronos « match » sur des matchs différents de cette série (ex. « Tatum marque plus de 30 points »)."}
          </p>
          <p className={styles.body}>
            Chaque prono a un niveau de difficulté de 1 à 5, calculé à partir de sa probabilité (ou fixé par un admin) : tu n&apos;as rien à choisir. Un prono que
            l&apos;IA sait calculer automatiquement est validé directement, sans attendre un admin ;
            un prono qu&apos;elle ne sait pas calculer (blessure, formulation trop vague...) attend
            la validation d&apos;un admin. Dans tous les cas, un admin garde la main pour corriger un
            prono après coup.{" "}
            {isDailyMatch
              ? "Le prono se verrouille au coup d'envoi du match visé."
              : "Le prono « série » se verrouille au 1ᵉʳ match de la série, chaque prono « match » au coup d'envoi du match visé."}
          </p>
          <p className={styles.body}>
            La probabilité affichée à la validation est provisoire. Elle est recalculée au coup d&apos;envoi avec les
            dernières stats connues : c&apos;est ce calcul qui fixe la difficulté et les points, et deux pronos
            identiques sur un même match valent alors le même nombre de points. Si un admin a fixé la difficulté,
            elle ne bouge plus.
          </p>
          <p className={styles.body}>
            Si un joueur visé par ton prono ne joue pas le match (blessure, repos, choix du coach), le prono
            est perdu. Vérifie le rapport de blessures avant de valider ton prono.
          </p>
          <p className={styles.baremeLabel}>Barème par difficulté</p>
          <BetDifficulteGrid competitionType={isDailyMatch ? "DAILY_MATCH" : undefined} />
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Bien rédiger un prono">
          <h2 className={styles.sectionTitle}>Bien rédiger un prono</h2>
          <p className={styles.body}>
            Ton prono est analysé automatiquement par une IA qui le transforme en probabilité. Plus il vise un
            joueur, une équipe et un seuil chiffré précis, mieux il est reconnu — et plus vite il est validé,
            sans attendre un admin.
          </p>
          <p className={styles.body}>
            « 25 points », « +25 points » et « au moins 25 points » veulent dire 25 ou plus. « Plus de 25 points »
            veut dire 26 ou plus. Pour un nombre précis, écris « exactement 25 points ».
          </p>
          <p className={styles.baremeLabel}>Ce qui fonctionne bien</p>
          <ul className={styles.list}>
            <li className={styles.listItem}>
              <span>
                <strong>Un joueur, une stat</strong> — « Nikola Jokic réalise un triple-double. », « Jaylen Brown
                marque plus de 30 points. »
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Une équipe, une stat</strong> — « Les Boston Celtics inscrivent plus de 45 rebonds. »
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Le match dans son ensemble</strong> — « Le match ira en prolongation. », « Aucun panier n&apos;est
                marqué au buzzer durant le match. »
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Un duel entre 2 joueurs ou équipes</strong> — « Jaylen Brown marque plus de points que tout
                autre joueur du match. », « Le banc des Spurs marque au moins deux fois plus de points que le banc
                des Knicks. »
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Plusieurs conditions à la fois</strong> — « Cade Cunningham marque plus de 25 points et
                réalise plus de 5 passes décisives. » Un « ou » peut même se glisser dans l&apos;une des conditions :
                « Nikola Jokic réalise un triple-double avec au moins 40 points et au moins 20 rebonds ou passes. »
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Un groupe de joueurs</strong> — « Les 10 joueurs titulaires marquent chacun plus de 8 points.
                », « Au moins un joueur réalise un triple-double durant le match. »
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Un événement précis</strong> — « Devin Vassell inscrit le dernier panier du match. »,
                « Victor Wembanyama réalise au moins 1 contre sur Chet Holmgren. », « Orlando Magic reçoit exactement
                2 fautes techniques dans le match. »
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Une période précise</strong> — « Les New York Knicks gagnent au moins 2 quarts-temps dans le
                match. »
              </span>
            </li>
          </ul>
          <p className={styles.baremeLabel}>Ce qui n&apos;est pas calculable automatiquement</p>
          <p className={styles.body}>
            Certains pronos ne peuvent pas être résolus, faute de donnée de jeu officielle ou parce qu&apos;ils ne
            renvoient à aucun événement réel : une blessure, le score exact du match, un panier à 4 points
            (n&apos;existe pas), une égalité stricte entre deux joueurs, ou une formulation qui ne vise ni stat ni
            événement précis (décision arbitrale, private joke...). Un admin peut toujours refuser ou ajuster un prono
            qui n&apos;entre dans aucune de ces cases.
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Ligues entre amis">
          <h2 className={styles.sectionTitle}>Ligues entre amis</h2>
          <p className={styles.body}>
            Rejoins une ligue avec un code pour comparer tes résultats à un groupe restreint plutôt qu&apos;à
            tout le monde. Une ligue ne change rien au calcul des points : c&apos;est une vue filtrée du même
            classement, du même bracket et des mêmes résultats. Tu peux appartenir à plusieurs ligues en même
            temps.
          </p>
        </section>
        </>
        )}

        <section className={`${styles.section} glass-card`} aria-label="Classement">
          <h2 className={styles.sectionTitle}>Classement</h2>
          <p className={styles.body}>
            Un seul classement additionne{" "}
            {[
              "les points de matchs",
              ...(isDailyMatch ? [] : ["de bracket"]),
              ...(personalBets ? ["de pronos personnalisés"] : []),
              ...(hasXmasCombo ? ["le Combo de Noël"] : []),
            ].join(", ")}
            .{" "}
            En cas
            d&apos;égalité, l&apos;ordre de départage est :
          </p>
          <RankingTiebreakList />
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Badges">
          <h2 className={styles.sectionTitle}>Badges</h2>
          <p className={styles.body}>
            En plus du classement, des badges permanents récompensent la régularité et les exploits (une
            série de bons pronos, un triple-double deviné...). Valables à vie, toutes compétitions
            confondues, la plupart sans comparaison entre joueurs — un accomplissement personnel,
            consultable dans Profil &gt; Badges. Seul « Podiumista » fait exception : il compte tes jours
            passés dans le top 3 du classement, donc par rapport aux autres.
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Superlatifs de fin de compétition">
          <h2 className={styles.sectionTitle}>Superlatifs de fin de compétition</h2>
          <p className={styles.body}>
            {`À la clôture d'une compétition, ${isDailyMatch ? 3 : 5} titres sont décernés d'après les stats de la saison — un pur bonus fun, sans impact sur le classement ni sur les points. En cas d'ex æquo, tous les joueurs à égalité reçoivent le titre ; un titre n'est jamais décerné à 0/valeur nulle.`}
          </p>
          <ul className={styles.list}>
            <li className={styles.listItem}>
              <span>
                <strong>Nostradamus</strong> — le plus de bons vainqueurs devinés.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Sniper</strong>{" — le plus d'écarts exacts devinés."}
              </span>
            </li>
            {!isDailyMatch && (
              <>
                <li className={styles.listItem}>
                  <span>
                    <strong>Meilleur bracket</strong> — le plus de points marqués sur le bracket.
                  </span>
                </li>
                <li className={styles.listItem}>
                  <span>
                    <strong>Meilleur 1ᵉʳ tour</strong> — le plus de points marqués sur les pronos du 1ᵉʳ tour.
                  </span>
                </li>
              </>
            )}
            <li className={styles.listItem}>
              <span>
                <strong>Plus grosse remontée</strong> — le plus grand gain de rang entre le début et la fin
                de la compétition.
              </span>
            </li>
          </ul>
        </section>
      </div>
    </ScreenShell>
  );
}
