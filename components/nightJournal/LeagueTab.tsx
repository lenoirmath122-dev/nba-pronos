"use client";

import type { ComboTable, JournalEditionContent, LeagueSection } from "@/lib/nightJournal/content";
import { formatMultiplier } from "@/lib/scoring/xmasCombo";
import { nameOf, paragraphs, splitMentions, type JournalNames } from "./types";
import s from "./NightJournal.module.css";

/** Texte dont les pseudos ressortent (gras + couleur). */
function Rich({ text, names }: { text: string; names: JournalNames }) {
  return (
    <>
      {splitMentions(text, names).map((p, i) =>
        p.mention ? (
          <strong key={i} className={s.pseudo}>
            {p.text}
          </strong>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

function Combo({ combo, names }: { combo: ComboTable; names: JournalNames }) {
  return (
    <div className={s.combo}>
      <p className={s.summary}>{combo.regle}</p>
      <ul className={s.comboTiers} aria-label="Paliers du combo">
        {combo.paliers.map((t) => (
          <li key={t.bonsVainqueurs}>
            <span>{t.bonsVainqueurs} bons vainqueurs</span>
            <b>{formatMultiplier(t.multiplicateur)}</b>
            <span>{t.joueurs === 0 ? "personne" : `${t.joueurs} joueur${t.joueurs > 1 ? "s" : ""}`}</span>
          </li>
        ))}
      </ul>
      {combo.exemple ? (
        <p className={s.summary}>
          <Rich text={combo.exemple} names={names} />
        </p>
      ) : null}
      <ul className={s.comboRows} aria-label="Joueurs récompensés">
        {combo.lignes.map((l, i) => (
          <li key={`${l.userId ?? "x"}-${i}`}>
            <span className={l.userId && names[l.userId] ? s.pseudo : undefined}>{nameOf(names, l.userId)}</span>
            <span className={s.comboCalc}>
              {l.pointsDesPronos} pts, {formatMultiplier(l.multiplicateur)}
            </span>
            <b className={s.comboGain}>+{l.points}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Section({ sec, names }: { sec: LeagueSection; names: JournalNames }) {
  return (
    <section className={s.section} aria-labelledby={`sec-${sec.id}`}>
      <p className={s.kicker}>{sec.surtitre}</p>
      <h3 id={`sec-${sec.id}`} className={s.sectionTitle}>
        <Rich text={sec.titre} names={names} />
      </h3>
      {paragraphs(sec.texte).map((t, i) => (
        <p key={i} className={s.body}>
          <Rich text={t} names={names} />
        </p>
      ))}
      {sec.combo ? <Combo combo={sec.combo} names={names} /> : null}
      {sec.chute ? (
        <p className={s.closing}>
          <Rich text={sec.chute} names={names} />
        </p>
      ) : null}
    </section>
  );
}

export function LeagueTab({
  content,
  names,
  onOpenAllPronos,
}: {
  content: JournalEditionContent;
  names: JournalNames;
  onOpenAllPronos: () => void;
}) {
  const { league } = content;
  const visible = league.sections.filter((x) => !x.hidden);
  // Les récits de match ferment l'article, après le podium.
  const matchs = visible.filter((x) => x.categorie === "le_match");
  const sections = visible.filter((x) => x.categorie !== "le_match");
  return (
    <article className={s.article} aria-label="La nuit de la ligue">
      <h2 className={s.headline}>
        <Rich text={league.titre} names={names} />
      </h2>
      <p className={s.deck}>
        <Rich text={league.chapeau} names={names} />
      </p>
      <p className={s.byline}>Par la rédaction de Panier Ballon</p>
      {content.resultats.length > 0 ? (
        <ul className={s.scores} aria-label="Scores de la nuit">
          {content.resultats.map((r) => (
            <li key={r.matchId}>{r.score}</li>
          ))}
        </ul>
      ) : null}
      {paragraphs(league.intro).map((t, i) => (
        <p key={i} className={s.body}>
          <Rich text={t} names={names} />
        </p>
      ))}

      {sections.map((sec) => (
        <Section key={sec.id} sec={sec} names={names} />
      ))}

      <section className={s.section} aria-labelledby="sec-bilan">
        <p className={s.kicker}>Le bilan</p>
        <h3 id="sec-bilan" className={s.sectionTitle}>
          Le podium de la nuit
        </h3>
        {league.bilan.podium.length > 0 ? (
          <ol className={s.podium}>
            {league.bilan.podium.map((p, i) => (
              <li key={`${p.userId ?? "x"}-${i}`}>
                <span className={s.podiumRank}>{i + 1}</span>
                <span className={`${s.podiumName} ${p.userId && names[p.userId] ? s.pseudo : ""}`}>{nameOf(names, p.userId)}</span>
                <span className={s.podiumPts}>
                  {p.points} pt{p.points > 1 ? "s" : ""}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
        {paragraphs(league.bilan.texte).map((t, i) => (
          <p key={i} className={s.body}>
            <Rich text={t} names={names} />
          </p>
        ))}
        {league.bilan.bonus.tranches > 0 ? (
          <p className={s.summary}>
            Paris : {league.bilan.bonus.reussis} réussi{league.bilan.bonus.reussis > 1 ? "s" : ""} sur {league.bilan.bonus.tranches}.
          </p>
        ) : null}
      </section>

      {matchs.length > 0 ? (
        <>
          <h3 className={s.groupTitle}>{matchs.length > 1 ? "Les matchs de la nuit" : "Le match de la nuit"}</h3>
          {matchs.map((sec) => (
            <Section key={sec.id} sec={sec} names={names} />
          ))}
        </>
      ) : null}

      {league.motDeMathieu ? (
        <figure className={s.mot}>
          <blockquote>{league.motDeMathieu}</blockquote>
          <figcaption>Le mot de Mathieu</figcaption>
        </figure>
      ) : null}

      {content.allPronos.length > 0 ? (
        <p className={s.invite}>
          <button type="button" className={s.linkButton} onClick={onOpenAllPronos}>
            Lire tous les pronos de la nuit
          </button>
        </p>
      ) : null}
    </article>
  );
}
