"use client";

import type { JournalEditionContent } from "@/lib/nightJournal/content";
import { nameOf, paragraphs, type JournalNames } from "./types";
import s from "./NightJournal.module.css";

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
  const sections = league.sections.filter((x) => !x.hidden);
  return (
    <article className={s.article} aria-label="La nuit de la ligue">
      <h2 className={s.headline}>{league.titre}</h2>
      <p className={s.deck}>{league.chapeau}</p>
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
          {t}
        </p>
      ))}

      {sections.map((sec) => (
        <section key={sec.id} className={s.section} aria-labelledby={`sec-${sec.id}`}>
          <p className={s.kicker}>{sec.surtitre}</p>
          <h3 id={`sec-${sec.id}`} className={s.sectionTitle}>
            {sec.titre}
          </h3>
          {paragraphs(sec.texte).map((t, i) => (
            <p key={i} className={s.body}>
              {t}
            </p>
          ))}
          {sec.chute ? <p className={s.closing}>{sec.chute}</p> : null}
        </section>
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
                <span className={s.podiumName}>{nameOf(names, p.userId)}</span>
                <span className={s.podiumPts}>
                  {p.points} pt{p.points > 1 ? "s" : ""}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
        {paragraphs(league.bilan.texte).map((t, i) => (
          <p key={i} className={s.body}>
            {t}
          </p>
        ))}
        {league.bilan.bonus.tranches > 0 ? (
          <p className={s.summary}>
            Paris : {league.bilan.bonus.reussis} réussi{league.bilan.bonus.reussis > 1 ? "s" : ""} sur {league.bilan.bonus.tranches}.
          </p>
        ) : null}
      </section>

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
