import { detokenize, tokenize, type MentionableUser, type TokenUserInfo } from "@/lib/weeklyPopup/tokens";
import type { JournalEditionContent, LeagueArticle, LeagueHeadField } from "../content";

// Journal de la nuit, Lot 3 : retouche de l'article de la ligue par l'admin.
// Pur, sans base. L'éditeur affiche des pseudos (`@pseudo`), le stockage reste en
// jetons `{{u:id}}` (tokenize). Une retouche verrouille le champ (`lockedFields`)
// ou la rubrique (`locked`) et passe `source` à « manual » : une régénération ne
// l'écrase pas. Masquer et réordonner ne verrouillent pas (le rédacteur reprend
// `hidden` des rubriques libres).

export const LIMITS = { titre: 140, chapeau: 400, intro: 2500, bilan: 1500, motDeMathieu: 600, surtitre: 60, sectionTitre: 140, sectionTexte: 2500, chute: 400 } as const;

export type SectionEdit = { id: string; surtitre?: string; titre?: string; texte?: string; chute?: string; hidden?: boolean };

/** Ce que l'éditeur envoie : seulement les champs qu'il montre (pseudos en clair). */
export type ContentEdit = {
  titre?: string;
  chapeau?: string;
  intro?: string;
  bilan?: string;
  /** Chaîne vide = retirer le mot. */
  motDeMathieu?: string;
  sections?: SectionEdit[];
  /** Nouvel ordre : tous les identifiants de rubrique, une fois chacun. */
  order?: string[];
};

export type EditorFields = {
  titre: string;
  chapeau: string;
  intro: string;
  bilan: string;
  motDeMathieu: string;
  sections: { id: string; surtitre: string; titre: string; texte: string; chute: string; hidden: boolean; locked: boolean; source: string; featuredUserIds: string[] }[];
  lockedFields: LeagueHeadField[];
};

/** Texte tel que l'admin le lit : jetons → `@pseudo` réels (pas de filtre « discret » : c'est l'admin). */
export function showText(text: string, users: ReadonlyMap<string, TokenUserInfo>): string {
  return detokenize(text, users);
}

/** Valeurs de l'éditeur à partir du contenu stocké. */
export function editorFields(content: JournalEditionContent, users: ReadonlyMap<string, TokenUserInfo>): EditorFields {
  const a = content.league;
  const show = (t: string) => showText(t, users);
  return {
    titre: show(a.titre),
    chapeau: show(a.chapeau),
    intro: show(a.intro),
    bilan: show(a.bilan.texte),
    motDeMathieu: a.motDeMathieu ?? "",
    sections: a.sections.map((s) => ({
      id: s.id,
      surtitre: s.surtitre,
      titre: show(s.titre),
      texte: show(s.texte),
      chute: show(s.chute),
      hidden: s.hidden,
      locked: s.locked,
      source: s.source,
      featuredUserIds: s.featuredUserIds,
    })),
    lockedFields: a.lockedFields,
  };
}

export type EditResult = { ok: true; content: JournalEditionContent; changed: string[] } | { ok: false; errors: string[] };

const HEAD_FIELDS: { key: "titre" | "chapeau" | "intro"; label: string; max: number }[] = [
  { key: "titre", label: "Titre", max: LIMITS.titre },
  { key: "chapeau", label: "Chapeau", max: LIMITS.chapeau },
  { key: "intro", label: "Introduction", max: LIMITS.intro },
];

/**
 * Applique une retouche. Un champ identique à ce que l'admin voyait n'est pas
 * une retouche (sinon « un ancien joueur » deviendrait du texte figé et le
 * champ serait verrouillé sans raison). Ne modifie pas `content`.
 */
export function applyContentEdit(
  content: JournalEditionContent,
  edit: ContentEdit,
  users: ReadonlyMap<string, TokenUserInfo>,
  closedSet: readonly MentionableUser[],
): EditResult {
  const errors: string[] = [];
  const changed: string[] = [];
  const article: LeagueArticle = JSON.parse(JSON.stringify(content.league));
  const locked = new Set<LeagueHeadField>(article.lockedFields);
  const same = (stored: string, submitted: string) => showText(stored, users) === submitted;
  const store = (raw: string) => tokenize(raw, closedSet).trim();

  for (const f of HEAD_FIELDS) {
    const v = edit[f.key];
    if (v === undefined || same(article[f.key], v)) continue;
    if (v.trim() === "") errors.push(`${f.label} : ne peut pas être vide.`);
    else if (v.length > f.max) errors.push(`${f.label} : ${v.length} caractères, maximum ${f.max}.`);
    else {
      article[f.key] = store(v);
      locked.add(f.key);
      changed.push(f.key);
    }
  }
  if (edit.bilan !== undefined && !same(article.bilan.texte, edit.bilan)) {
    if (edit.bilan.trim() === "") errors.push("Bilan : ne peut pas être vide.");
    else if (edit.bilan.length > LIMITS.bilan) errors.push(`Bilan : ${edit.bilan.length} caractères, maximum ${LIMITS.bilan}.`);
    else {
      article.bilan = { ...article.bilan, texte: store(edit.bilan) };
      locked.add("bilan");
      changed.push("bilan");
    }
  }
  if (edit.motDeMathieu !== undefined) {
    const mot = edit.motDeMathieu.trim();
    if (mot.length > LIMITS.motDeMathieu) errors.push(`Mot de Mathieu : ${mot.length} caractères, maximum ${LIMITS.motDeMathieu}.`);
    else if ((article.motDeMathieu ?? "") !== mot) {
      // Pas de jeton ici : le mot est signé et affiché tel quel.
      article.motDeMathieu = mot === "" ? null : mot;
      changed.push("motDeMathieu");
    }
  }

  const byId = new Map(article.sections.map((s) => [s.id, s]));
  for (const e of edit.sections ?? []) {
    const s = byId.get(e.id);
    if (!s) {
      errors.push(`Rubrique inconnue : ${e.id}.`);
      continue;
    }
    const label = s.surtitre || s.id;
    let textChanged = false;
    const fields: { key: "titre" | "texte" | "chute"; max: number; required: boolean }[] = [
      { key: "titre", max: LIMITS.sectionTitre, required: true },
      { key: "texte", max: LIMITS.sectionTexte, required: true },
      { key: "chute", max: LIMITS.chute, required: false },
    ];
    for (const f of fields) {
      const v = e[f.key];
      if (v === undefined || same(s[f.key], v)) continue;
      if (f.required && v.trim() === "") errors.push(`${label} (${f.key}) : ne peut pas être vide.`);
      else if (v.length > f.max) errors.push(`${label} (${f.key}) : ${v.length} caractères, maximum ${f.max}.`);
      else {
        s[f.key] = store(v);
        textChanged = true;
      }
    }
    if (e.surtitre !== undefined && e.surtitre !== s.surtitre) {
      if (e.surtitre.trim() === "" || e.surtitre.length > LIMITS.surtitre) errors.push(`${label} (surtitre) : 1 à ${LIMITS.surtitre} caractères.`);
      else {
        s.surtitre = e.surtitre.trim();
        textChanged = true;
      }
    }
    if (textChanged) {
      s.locked = true;
      s.source = "manual";
      changed.push(`section:${s.id}`);
    }
    if (e.hidden !== undefined && e.hidden !== s.hidden) {
      s.hidden = e.hidden;
      changed.push(`${e.hidden ? "masque" : "affiche"}:${s.id}`);
    }
  }

  if (edit.order) {
    const ids = article.sections.map((s) => s.id);
    const valid = edit.order.length === ids.length && new Set(edit.order).size === ids.length && edit.order.every((id) => byId.has(id));
    if (!valid) errors.push("Ordre des rubriques invalide.");
    else if (edit.order.some((id, i) => id !== ids[i])) {
      article.sections = edit.order.map((id) => byId.get(id)!);
      changed.push("ordre");
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  if (changed.length === 0) return { ok: true, content, changed };
  article.lockedFields = [...locked];
  if (changed.some((c) => c === "titre" || c === "chapeau" || c === "intro" || c === "bilan")) article.source = "manual";
  return { ok: true, content: { ...content, league: article }, changed };
}
