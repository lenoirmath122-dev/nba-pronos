"use client";

import { useId, useState } from "react";
import type { PersonalBonusLine, PersonalEdition, PersonalMatch } from "@/lib/nightJournal/content";
import { formatMultiplier } from "@/lib/scoring/xmasCombo";
import type { PronoFact } from "@/lib/nightJournal/types";
import { paragraphs } from "./types";
import s from "./NightJournal.module.css";

function ordinal(n: number): string {
  return n === 1 ? "1er" : `${n}e`;
}

function Arrow({ up }: { up: boolean }) {
  return (
    <svg className={s.arrow} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
      <path d={up ? "M6 10V2M2.5 5.5 6 2l3.5 3.5" : "M6 2v8M2.5 6.5 6 10l3.5-3.5"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

function plural(n: number, one: string, many: string): string {
  return n > 1 ? many : one;
}

/** Bandeau de trois chiffres au plus : points, rang, bons vainqueurs. */
function Figures({ me }: { me: PersonalEdition }) {
  const { chiffres, detail } = me;
  const active = detail.pronos.length > 0 || detail.bonus.length > 0 || detail.bonusCompetition.length > 0;
  const items: { key: string; label: string; value: React.ReactNode; note?: React.ReactNode }[] = [];
  if (active) {
    items.push({
      key: "points",
      label: "Points de la nuit",
      value: <>{chiffres.pointsNuit > 0 ? "+" : ""}{chiffres.pointsNuit}</>,
    });
  }
  if (chiffres.rang) {
    const { rang, exAequo } = chiffres.rang;
    let note: React.ReactNode = null;
    if (chiffres.premierClassement) note = "Premier classement";
    else if (chiffres.evolution && chiffres.evolution > 0)
      note = (
        <span className={s.up}>
          <Arrow up /> +{chiffres.evolution} {plural(chiffres.evolution, "place", "places")}
        </span>
      );
    else if (chiffres.evolution && chiffres.evolution < 0)
      note = (
        <span className={s.down}>
          <Arrow up={false} /> −{Math.abs(chiffres.evolution)} {plural(Math.abs(chiffres.evolution), "place", "places")}
        </span>
      );
    else if (chiffres.evolution === 0) note = "Position stable";
    items.push({
      key: "rang",
      label: "Classement",
      value: ordinal(rang),
      note: (
        <>
          {exAequo ? <span className={s.exaequo}>ex aequo</span> : null}
          {note}
        </>
      ),
    });
  }
  if (chiffres.bonsVainqueurs.total > 0) {
    items.push({
      key: "bons",
      label: plural(chiffres.bonsVainqueurs.bons, "Bon vainqueur", "Bons vainqueurs"),
      value: (
        <>
          {chiffres.bonsVainqueurs.bons}
          <small className={s.sur}>/{chiffres.bonsVainqueurs.total}</small>
        </>
      ),
    });
  }
  if (items.length === 0) return null;
  return (
    <dl className={s.figures} data-count={items.length} aria-label="Ta nuit en chiffres">
      {items.map((it) => (
        <div key={it.key} className={s.figure}>
          <dt>{it.label}</dt>
          <dd>
            <span className={s.figureValue}>{it.value}</span>
            {it.note ? <span className={s.figureNote}>{it.note}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function pronoVerdict(p: PronoFact): string {
  if (!p.calcule) return "En attente";
  if (p.bonVainqueur === false) return "Raté";
  if (p.ecartExact) return "Bon vainqueur, écart exact";
  return "Bon vainqueur";
}

export function PronoLine({ p }: { p: PronoFact }) {
  const ok = p.calcule && p.bonVainqueur === true;
  return (
    <li className={s.prono}>
      <span className={s.pronoMatch}>{p.match}</span>
      <span className={s.pronoDetail}>
        Ton choix : {p.choix}
        {p.ecartPrevu !== null ? `, écart prévu ${p.ecartPrevu}` : ""}
        {p.ecartReel !== null && p.calcule ? ` (réel ${p.ecartReel})` : ""}
      </span>
      <span className={`${s.pronoResult} ${ok ? s.ok : ""}`}>
        {pronoVerdict(p)}
        {p.calcule ? <b>{p.pointsTotal > 0 ? ` +${p.pointsTotal}` : " 0"} pt{p.pointsTotal > 1 ? "s" : ""}</b> : null}
      </span>
    </li>
  );
}

function BonusLine({ b }: { b: PersonalBonusLine }) {
  return (
    <li className={s.prono}>
      <span className={s.pronoMatch}>{b.enonce}</span>
      {b.preuve ? <span className={s.pronoDetail}>{b.preuve}</span> : null}
      <span className={`${s.pronoResult} ${b.statut === "réussi" ? s.ok : ""}`}>
        Pari {b.statut}
        {b.statut !== "en attente" ? <b>{b.points > 0 ? ` +${b.points}` : " 0"} pt{b.points > 1 ? "s" : ""}</b> : null}
      </span>
    </li>
  );
}

function pronoPhrase(p: PronoFact): string {
  const prevu = p.ecartPrevu !== null ? ` de ${p.ecartPrevu}` : "";
  if (!p.calcule) return `Ton prono : ${p.choix}${prevu}. En attente.`;
  const reel = p.ecartReel !== null && p.ecartPrevu !== null && !p.ecartExact ? `, écart réel ${p.ecartReel}` : "";
  return `Ton prono : ${p.choix}${prevu}. ${pronoVerdict(p)}${reel}.`;
}

function MatchLine({ m }: { m: PersonalMatch }) {
  const joue = m.prono !== null || m.paris.length > 0;
  return (
    <li className={s.prono}>
      <span className={s.matchHead}>
        <span className={s.pronoMatch}>{m.score}</span>
        {joue ? <b className={m.points > 0 ? s.matchPts : s.matchZero}>{signed(m.points)}</b> : <span className={s.matchZero}>pas de prono</span>}
      </span>
      {m.prono ? (
        <span className={s.pronoDetail}>
          {pronoPhrase(m.prono)}
          {m.prono.calcule ? <b> {signed(m.prono.pointsTotal)}</b> : null}
        </span>
      ) : (
        <span className={s.pronoDetail}>{m.resume}</span>
      )}
      {m.paris.map((b, i) => (
        <span key={i} className={s.pronoDetail}>
          Pari « {b.enonce} » : <span className={b.statut === "réussi" ? s.up : undefined}>{b.statut}</span>
          {b.preuve ? `. ${b.preuve.replace(/\.\s*$/, "")}` : ""}.{b.statut !== "en attente" ? <b> {signed(b.points)}</b> : null}
        </span>
      ))}
    </li>
  );
}

/** Tous les matchs de la nuit, puis le bonus de compétition et le total. */
function MatchByMatch({ me, matchs }: { me: PersonalEdition; matchs: PersonalMatch[] }) {
  return (
    <div className={s.detail}>
      <h3 className={s.detailTitle}>Ta nuit, match par match</h3>
      <ul className={s.pronoList}>
        {matchs.map((m) => (
          <MatchLine key={m.matchId} m={m} />
        ))}
        {me.detail.bonusCompetition.map((b) => (
          <li key={b.label} className={s.prono}>
            <span className={s.matchHead}>
              <span className={s.pronoMatch}>{b.label}</span>
              <b className={s.matchPts}>{signed(b.points)}</b>
            </span>
            {b.detail ? (
              <span className={s.pronoDetail}>
                {b.detail.bonsVainqueurs} bons vainqueurs : {b.detail.pointsDesPronos} pts de pronos, {formatMultiplier(b.detail.multiplicateur)}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {matchs.some((m) => m.prono || m.paris.length > 0) || me.detail.bonusCompetition.length > 0 ? (
        <p className={s.nightTotal}>
          <span>Total de ta nuit</span>
          <b>{signed(me.chiffres.pointsNuit)}</b>
        </p>
      ) : null}
    </div>
  );
}

function Detail({ me }: { me: PersonalEdition }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const { pronos, bonus, bonusCompetition } = me.detail;
  const n = pronos.length;
  const bons = pronos.filter((p) => p.calcule && p.bonVainqueur).length;
  const exacts = pronos.filter((p) => p.ecartExact).length;
  const total = pronos.reduce((acc, p) => acc + p.pointsTotal, 0);
  return (
    <div className={s.detail}>
      {n === 1 ? (
        <>
          <h3 className={s.detailTitle}>Ton prono</h3>
          <ul className={s.pronoList}>
            <PronoLine p={pronos[0]} />
          </ul>
        </>
      ) : null}
      {n >= 2 && n <= 3 ? (
        <>
          <h3 className={s.detailTitle}>Tes pronos</h3>
          <ul className={s.pronoList}>
            {pronos.map((p) => (
              <PronoLine key={p.match} p={p} />
            ))}
          </ul>
        </>
      ) : null}
      {n >= 4 ? (
        <>
          <h3 className={s.detailTitle}>Tes {n} pronos</h3>
          <p className={s.summary}>
            {bons} {plural(bons, "bon vainqueur", "bons vainqueurs")} sur {n}
            {exacts > 0 ? `, ${exacts} ${plural(exacts, "écart exact", "écarts exacts")}` : ""}, {total} pt{total > 1 ? "s" : ""} au total.
          </p>
          <button type="button" className={s.linkButton} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((v) => !v)}>
            {open ? "Masquer le détail" : `Voir le détail des ${n} pronos`}
          </button>
          <ul id={listId} className={s.pronoList} hidden={!open}>
            {pronos.map((p) => (
              <PronoLine key={p.match} p={p} />
            ))}
          </ul>
        </>
      ) : null}
      {bonus.length > 0 ? (
        <>
          <h3 className={s.detailTitle}>{plural(bonus.length, "Ton pari", "Tes paris")}</h3>
          <ul className={s.pronoList}>
            {bonus.map((b) => (
              <BonusLine key={b.enonce} b={b} />
            ))}
          </ul>
        </>
      ) : null}
      {bonusCompetition.length > 0 ? (
        <>
          <h3 className={s.detailTitle}>Bonus de la compétition</h3>
          <ul className={s.pronoList}>
            {bonusCompetition.map((b) => (
              <li key={b.label} className={s.prono}>
                <span className={s.pronoMatch}>{b.label}</span>
                <span className={`${s.pronoResult} ${s.ok}`}>
                  <b>+{b.points} pts</b>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

export function MyNight({ me, onOpenLeague }: { me: PersonalEdition; onOpenLeague: () => void }) {
  const { editorial } = me;
  return (
    <article className={s.article} aria-label="Ma nuit">
      <h2 className={s.headline}>{editorial.titre}</h2>
      <p className={s.deck}>{editorial.chapeau}</p>
      <Figures me={me} />
      {paragraphs(editorial.intro).map((t, i) => (
        <p key={i} className={s.body}>
          {t}
        </p>
      ))}
      {me.detail.matchs?.length ? <MatchByMatch me={me} matchs={me.detail.matchs} /> : <Detail me={me} />}
      {editorial.chute ? <p className={s.closing}>{editorial.chute}</p> : null}
      {me.citeDansLaLigue ? (
        <p className={s.invite}>
          Tu as fait parler de toi cette nuit.{" "}
          <button type="button" className={s.linkButton} onClick={onOpenLeague}>
            Lis La nuit de la ligue
          </button>
        </p>
      ) : null}
    </article>
  );
}
