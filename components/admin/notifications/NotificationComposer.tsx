"use client";

import { useState, useTransition } from "react";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  deleteTemplate,
  previewBroadcast,
  saveTemplate,
  sendBroadcast,
  sendTestBroadcast,
  type NotifyResult,
} from "@/lib/actions/admin-notifications";
import {
  CHANNELS,
  CHANNELS_LABEL,
  KINDS,
  KIND_LABEL,
  LINK_OPTIONS,
  needsDoubleConfirmation,
  type BroadcastChannels,
  type BroadcastForm,
  type BroadcastKind,
  type BroadcastTarget,
  type PreviewCounts,
} from "@/lib/admin-notify";
import { BODY_MAX, EMAIL_BODY_MAX, TITLE_MAX } from "@/lib/admin-notify/config";
import type { TemplateItem } from "@/lib/queries/admin-notifications";
import { NotificationPreview } from "./NotificationPreview";
import styles from "./Notifications.module.css";

// Formulaire d'envoi. Rien ne part sans passer par la modale de confirmation,
// sauf le test, qui ne vise que l'admin connecté.

type TargetType = BroadcastTarget["type"];

const TARGET_LABEL: Record<TargetType, string> = {
  all: "Tous les joueurs",
  users: "Joueurs choisis",
  competition: "Une compétition",
  segment: "Sans prono ce soir",
};

const CUSTOM = "__custom";

type Props = {
  players: { id: string; pseudo: string }[];
  competitions: { id: string; name: string; status: string }[];
  templates: TemplateItem[];
};

export function NotificationComposer({ players, competitions, templates }: Props) {
  const [kind, setKind] = useState<BroadcastKind>("annonce");
  const [targetType, setTargetType] = useState<TargetType>("all");
  const [playerIds, setPlayerIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [competitionId, setCompetitionId] = useState(
    competitions.find((c) => c.status === "ACTIVE")?.id ?? competitions[0]?.id ?? ""
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [link, setLink] = useState<string>(LINK_OPTIONS[0].url);
  const [customLink, setCustomLink] = useState("");
  const [channels, setChannels] = useState<BroadcastChannels>("auto");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [confirmation, setConfirmation] = useState<PreviewCounts | null>(null);
  const [checked, setChecked] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const url = link === CUSTOM ? customLink : link;
  const target: BroadcastTarget =
    targetType === "users"
      ? { type: "users", ids: playerIds }
      : targetType === "competition"
        ? { type: "competition", ids: competitionId ? [competitionId] : [] }
        : targetType === "segment"
          ? { type: "segment", segment: "no_prediction_tonight" }
          : { type: "all" };
  const form: BroadcastForm = { kind, title, body, emailBody, url, target, channels, scheduledLocal };
  const double = needsDoubleConfirmation(target, kind);
  const visiblePlayers = players.filter((p) => p.pseudo.toLowerCase().includes(search.trim().toLowerCase()));

  function run(task: () => Promise<NotifyResult>) {
    setFeedback(null);
    startTransition(async () => {
      const result = await task();
      setFeedback(result.success ? { ok: true, text: result.message } : { ok: false, text: result.error });
      setConfirmation(null);
    });
  }

  function askConfirmation() {
    setFeedback(null);
    setChecked(false);
    startTransition(async () => {
      const result = await previewBroadcast(form);
      if (result.success) setConfirmation(result.counts);
      else setFeedback({ ok: false, text: result.error });
    });
  }

  function applyTemplate(id: string) {
    setTemplateId(id);
    const template = templates.find((t) => t.id === id);
    if (!template) return;
    setKind(template.kind);
    setTitle(template.title);
    setBody(template.body);
    setEmailBody(template.emailBody);
    setTemplateName(template.name);
    if (LINK_OPTIONS.some((o) => o.url === template.url)) setLink(template.url);
    else {
      setLink(CUSTOM);
      setCustomLink(template.url);
    }
  }

  function togglePlayer(id: string) {
    setPlayerIds((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  }

  return (
    <>
      <section className={styles.card}>
        <h3 className={styles.sectionTitle}>Nouveau message</h3>
        <div className={styles.form}>
          {templates.length > 0 && (
            <label className={styles.field}>
              <span className={styles.label}>Partir d&apos;un modèle</span>
              <select className={styles.input} value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                <option value="">Aucun</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className={styles.field}>
            <span className={styles.label}>Type</span>
            <select className={styles.input} value={kind} onChange={(e) => setKind(e.target.value as BroadcastKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <span className={styles.hint}>
              {kind === "annonce" && "E-mail seulement aux joueurs inscrits aux annonces (peu nombreux, c'est voulu)."}
              {kind === "relance" && "E-mail aux joueurs qui gardent les rappels de pronos activés."}
            </span>
          </label>
          {kind === "important" && (
            <p className={styles.warning}>
              « Important » ignore les désinscriptions e-mail : réservé à un incident ou à un problème de compte, jamais
              à de la promotion (RGPD).
            </p>
          )}

          <label className={styles.field}>
            <span className={styles.label}>Destinataires</span>
            <select className={styles.input} value={targetType} onChange={(e) => setTargetType(e.target.value as TargetType)}>
              {(Object.keys(TARGET_LABEL) as TargetType[]).map((t) => (
                <option key={t} value={t}>
                  {TARGET_LABEL[t]}
                </option>
              ))}
            </select>
          </label>

          {targetType === "users" && (
            <div className={styles.field}>
              <input
                className={styles.input}
                type="search"
                aria-label="Chercher un pseudo"
                placeholder="Chercher un pseudo"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <ul className={styles.playerList}>
                {visiblePlayers.map((p) => (
                  <li key={p.id}>
                    <label className={styles.check}>
                      <input type="checkbox" checked={playerIds.includes(p.id)} onChange={() => togglePlayer(p.id)} />
                      {p.pseudo}
                    </label>
                  </li>
                ))}
              </ul>
              <span className={styles.hint}>{playerIds.length} joueur(s) choisi(s)</span>
            </div>
          )}

          {targetType === "competition" && (
            <label className={styles.field}>
              <span className={styles.label}>Compétition</span>
              <select className={styles.input} value={competitionId} onChange={(e) => setCompetitionId(e.target.value)}>
                {competitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span className={styles.hint}>Les joueurs qui y ont au moins un prono, un pari ou un bracket.</span>
            </label>
          )}

          <label className={styles.field}>
            <span className={styles.fieldHead}>
              <span className={styles.label}>Titre</span>
              <span className={styles.hint}>
                {title.length}/{TITLE_MAX}
              </span>
            </span>
            <input className={styles.input} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldHead}>
              <span className={styles.label}>Texte</span>
              <span className={styles.hint}>
                {body.length}/{BODY_MAX}
              </span>
            </span>
            <textarea className={styles.input} rows={3} value={body} maxLength={BODY_MAX} onChange={(e) => setBody(e.target.value)} />
          </label>

          <NotificationPreview title={title} body={body} />

          <label className={styles.field}>
            <span className={styles.label}>Lien ouvert au toucher</span>
            <select className={styles.input} value={link} onChange={(e) => setLink(e.target.value)}>
              {LINK_OPTIONS.map((o) => (
                <option key={o.url} value={o.url}>
                  {o.label}
                </option>
              ))}
              <option value={CUSTOM}>Autre page du site</option>
            </select>
          </label>
          {link === CUSTOM && (
            <input
              className={styles.input}
              aria-label="Adresse de la page"
              placeholder="/stats"
              value={customLink}
              onChange={(e) => setCustomLink(e.target.value)}
            />
          )}

          <label className={styles.field}>
            <span className={styles.label}>Texte de l&apos;e-mail (facultatif)</span>
            <textarea
              className={styles.input}
              rows={5}
              value={emailBody}
              maxLength={EMAIL_BODY_MAX}
              onChange={(e) => setEmailBody(e.target.value)}
            />
            <span className={styles.hint}>Vide : l&apos;e-mail reprend le texte du push.</span>
          </label>

          <label className={styles.field}>
            <span className={styles.label}>Canal</span>
            <select className={styles.input} value={channels} onChange={(e) => setChannels(e.target.value as BroadcastChannels)}>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNELS_LABEL[c]}
                </option>
              ))}
            </select>
            <span className={styles.hint}>
              {channels === "auto" && "Push si le joueur a un appareil actif, sinon e-mail."}
              {channels === "both" && "Push et e-mail (préférences e-mail respectées)."}
              {channels === "email" && "E-mail uniquement, par exemple pour inciter à activer le push."}
            </span>
          </label>

          <label className={styles.field}>
            <span className={styles.label}>Programmer (heure de Paris, ±15 min)</span>
            <input
              className={styles.input}
              type="datetime-local"
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
            />
            <span className={styles.hint}>Vide : envoi immédiat.</span>
          </label>

          <div className={styles.actions}>
            <button type="button" className={styles.secondary} disabled={isPending} onClick={() => run(() => sendTestBroadcast(form))}>
              M&apos;envoyer un test
            </button>
            <button type="button" className={styles.primary} disabled={isPending} onClick={askConfirmation}>
              {isPending ? "Patiente…" : scheduledLocal ? "Programmer…" : "Envoyer…"}
            </button>
          </div>

          {feedback && (
            <p className={feedback.ok ? styles.success : styles.error} role="status">
              {feedback.text}
            </p>
          )}
        </div>
      </section>

      <section className={styles.card}>
        <h3 className={styles.sectionTitle}>Modèles</h3>
        <p className={styles.meta}>Enregistre le message en cours. Un nom déjà pris remplace le modèle.</p>
        <input
          className={styles.input}
          aria-label="Nom du modèle"
          placeholder="Nom du modèle"
          value={templateName}
          onChange={(e) => setTemplateName(e.target.value)}
        />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled={isPending}
            onClick={() => run(() => saveTemplate({ name: templateName, kind, title, body, emailBody, url }))}
          >
            Enregistrer comme modèle
          </button>
          {templateId && (
            <button
              type="button"
              className={styles.danger}
              disabled={isPending}
              onClick={() => {
                if (!window.confirm("Supprimer ce modèle ?")) return;
                run(() => deleteTemplate(templateId));
                setTemplateId("");
              }}
            >
              Supprimer le modèle choisi
            </button>
          )}
        </div>
      </section>

      {confirmation && (
        <ModalDialog title="Confirmer l'envoi" onClose={() => !isPending && setConfirmation(null)}>
          <div className={styles.modalBody}>
            <p className={styles.itemTitle}>{title}</p>
            <p className={styles.meta}>{body}</p>
            <ul className={styles.counts}>
              <li>{confirmation.recipients} destinataire(s)</li>
              <li>{confirmation.push} par push</li>
              <li>{confirmation.email} par e-mail</li>
              <li>{confirmation.optout} sans envoi : désinscrits des e-mails</li>
              <li>{confirmation.unreachable} injoignable(s)</li>
            </ul>
            {scheduledLocal && (
              <p className={styles.meta}>
                Programmé le {scheduledLocal.replace("T", " à ")} (Paris). Les destinataires seront recalculés au moment de
                l&apos;envoi.
              </p>
            )}
            {kind === "important" && <p className={styles.warning}>Les désinscriptions e-mail seront ignorées.</p>}
            {double && (
              <label className={styles.check}>
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                Je confirme : {target.type === "all" ? "message à tous les joueurs" : "message important"}.
              </label>
            )}
            <div className={styles.actions}>
              <button type="button" className={styles.secondary} disabled={isPending} onClick={() => setConfirmation(null)}>
                Annuler
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={isPending || (double && !checked) || (!scheduledLocal && confirmation.push + confirmation.email === 0)}
                onClick={() => run(() => sendBroadcast(form, checked))}
              >
                {isPending ? "Envoi…" : scheduledLocal ? "Programmer" : "Envoyer"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </>
  );
}
