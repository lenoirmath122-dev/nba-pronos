"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveNightJournalEdit } from "@/lib/actions/admin-night-journal";
import { LIMITS, type ContentEdit, type EditorFields } from "@/lib/nightJournal/admin/edit";
import styles from "./NightJournalAdmin.module.css";

type Props = { editionId: string; initial: EditorFields; canEdit: boolean; published: boolean };

function Text({ label, value, onChange, max, rows = 1, disabled, locked }: { label: string; value: string; onChange: (v: string) => void; max: number; rows?: number; disabled: boolean; locked?: boolean }) {
  const over = value.length > max;
  return (
    <label className={styles.field}>
      <span className={styles.fieldHead}>
        <span className={styles.label}>
          {label} {locked ? <span className={`${styles.tag} ${styles.tagLock}`}>verrouillé</span> : null}
        </span>
        <span className={over ? styles.countError : styles.count}>{value.length}/{max}</span>
      </span>
      {rows > 1 ? (
        <textarea className={styles.textarea} rows={rows} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className={styles.input} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

/** Éditeur de l'article de la ligue. Les joueurs s'écrivent `@pseudo` ; le serveur retokenise. */
export function JournalEditor({ editionId, initial, canEdit, published }: Props) {
  const router = useRouter();
  const [f, setF] = useState<EditorFields>(initial);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const locked = new Set(f.lockedFields);

  const setSection = (id: string, patch: Partial<EditorFields["sections"][number]>) =>
    setF((cur) => ({ ...cur, sections: cur.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const move = (index: number, delta: number) =>
    setF((cur) => {
      const next = [...cur.sections];
      const to = index + delta;
      if (to < 0 || to >= next.length) return cur;
      [next[index], next[to]] = [next[to], next[index]];
      return { ...cur, sections: next };
    });

  const save = () => {
    if (published && !window.confirm("L'édition est publiée : la retouche est visible tout de suite par les joueurs. Enregistrer ?")) return;
    const edit: ContentEdit = {
      titre: f.titre,
      chapeau: f.chapeau,
      intro: f.intro,
      bilan: f.bilan,
      motDeMathieu: f.motDeMathieu,
      sections: f.sections.map((s) => ({ id: s.id, surtitre: s.surtitre, titre: s.titre, texte: s.texte, chute: s.chute, hidden: s.hidden })),
      order: f.sections.map((s) => s.id),
    };
    setFeedback(null);
    start(async () => {
      const r = await saveNightJournalEdit(editionId, edit);
      setFeedback(r.success ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.success) router.refresh();
    });
  };

  const off = !canEdit || pending;
  return (
    <div className={styles.stack}>
      <p className={styles.hint}>Écris les joueurs <strong>@pseudo</strong> (pseudo exact). Un champ retouché est verrouillé : une régénération ne l&apos;écrase pas.</p>
      <Text label="Titre" value={f.titre} onChange={(v) => setF({ ...f, titre: v })} max={LIMITS.titre} disabled={off} locked={locked.has("titre")} />
      <Text label="Chapeau" value={f.chapeau} onChange={(v) => setF({ ...f, chapeau: v })} max={LIMITS.chapeau} rows={2} disabled={off} locked={locked.has("chapeau")} />
      <Text label="Introduction" value={f.intro} onChange={(v) => setF({ ...f, intro: v })} max={LIMITS.intro} rows={4} disabled={off} locked={locked.has("intro")} />
      <Text label="Bilan" value={f.bilan} onChange={(v) => setF({ ...f, bilan: v })} max={LIMITS.bilan} rows={3} disabled={off} locked={locked.has("bilan")} />
      <Text label="Mot de Mathieu (facultatif, signé)" value={f.motDeMathieu} onChange={(v) => setF({ ...f, motDeMathieu: v })} max={LIMITS.motDeMathieu} rows={2} disabled={off} />

      <h3 className={styles.label}>Rubriques</h3>
      {f.sections.map((s, i) => (
        <fieldset key={s.id} className={`${styles.section} ${s.hidden ? styles.sectionHidden : ""}`} disabled={off}>
          <div className={styles.sectionHead}>
            <span className={styles.label}>
              {i + 1}. {s.surtitre}{" "}
              {s.locked ? <span className={`${styles.tag} ${styles.tagLock}`}>verrouillée</span> : null}
              {s.source === "manual" ? <span className={styles.tag}>retouchée</span> : null}
              {s.source === "template" ? <span className={styles.tag}>gabarit</span> : null}
            </span>
            <span className={styles.actions}>
              <button type="button" className={styles.secondary} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Monter la rubrique ${s.surtitre}`}>↑</button>
              <button type="button" className={styles.secondary} onClick={() => move(i, 1)} disabled={i === f.sections.length - 1} aria-label={`Descendre la rubrique ${s.surtitre}`}>↓</button>
              <label className={styles.check}>
                <input type="checkbox" checked={s.hidden} onChange={(e) => setSection(s.id, { hidden: e.target.checked })} />
                Masquer
              </label>
            </span>
          </div>
          <Text label="Titre" value={s.titre} onChange={(v) => setSection(s.id, { titre: v })} max={LIMITS.sectionTitre} disabled={off} />
          <Text label="Texte" value={s.texte} onChange={(v) => setSection(s.id, { texte: v })} max={LIMITS.sectionTexte} rows={4} disabled={off} />
          <Text label="Chute" value={s.chute} onChange={(v) => setSection(s.id, { chute: v })} max={LIMITS.chute} rows={2} disabled={off} />
        </fieldset>
      ))}

      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={save} disabled={off}>
          {pending ? "Enregistrement…" : "Enregistrer les retouches"}
        </button>
      </div>
      {!canEdit ? <p className={styles.hint}>Cette édition n&apos;est plus modifiable.</p> : null}
      {feedback ? <p className={feedback.ok ? styles.ok : styles.err} role="status">{feedback.text}</p> : null}
    </div>
  );
}
