"use client";

import { AnnouncementCard } from "@/components/announcements/AnnouncementDialog";
import {
  ANNOUNCEMENT_LINKS,
  isBracketType,
  type AnnouncementLink,
  type Announcements,
} from "@/lib/announcements/content";
import type { CompetitionType } from "@/lib/competitions/types";
import styles from "./drafts.module.css";

// Saisie des annonces (parcours de création et retouches après le lancement).

export function AnnouncementsForm({
  type,
  value,
  onChange,
  launchLocked = false,
}: {
  type: CompetitionType;
  value: Announcements;
  onChange: (value: Announcements) => void;
  /** Message déjà envoyé : il ne se modifie plus. */
  launchLocked?: boolean;
}) {
  const { popup, launch, presentation } = value;
  const setPopup = (patch: Partial<Announcements["popup"]>) => onChange({ ...value, popup: { ...popup, ...patch } });
  const setLaunch = (patch: Partial<Announcements["launch"]>) => onChange({ ...value, launch: { ...launch, ...patch } });
  const links = (Object.keys(ANNOUNCEMENT_LINKS) as AnnouncementLink[]).filter(
    (href) => isBracketType(type) || !href.endsWith("/bracket"),
  );

  return (
    <>
      <fieldset className={styles.card}>
        <legend className={styles.subtitle}>Popup d&apos;annonce</legend>
        <label className={styles.check}>
          <input type="checkbox" checked={popup.enabled} onChange={(e) => setPopup({ enabled: e.target.checked })} />
          Afficher une popup
        </label>
        {popup.enabled && (
          <>
            <label className={styles.field}>
              Titre
              <input className={styles.control} value={popup.title} maxLength={80} onChange={(e) => setPopup({ title: e.target.value })} />
            </label>
            <label className={styles.field}>
              Texte
              <textarea className={styles.control} rows={4} value={popup.body} maxLength={600} onChange={(e) => setPopup({ body: e.target.value })} />
            </label>
            <label className={styles.field}>
              Texte du bouton
              <input className={styles.control} value={popup.button} maxLength={30} onChange={(e) => setPopup({ button: e.target.value })} />
            </label>
            <label className={styles.field}>
              Le bouton mène à
              <select className={styles.control} value={popup.href} onChange={(e) => setPopup({ href: e.target.value as AnnouncementLink })}>
                {links.map((href) => (
                  <option key={href} value={href}>
                    {ANNOUNCEMENT_LINKS[href]}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              À partir du (vide : dès le lancement)
              <input type="date" className={styles.control} value={popup.startsOn} onChange={(e) => setPopup({ startsOn: e.target.value })} />
            </label>
            <label className={styles.field}>
              {isBracketType(type) ? "Jusqu'au (vide : fermeture du bracket)" : "Jusqu'au (vide : fin de la compétition)"}
              <input type="date" className={styles.control} value={popup.endsOn} onChange={(e) => setPopup({ endsOn: e.target.value })} />
            </label>
            <p className={styles.hint}>Aperçu</p>
            <div className={styles.preview}>
              <AnnouncementCard title={popup.title} body={popup.body} button={popup.button} />
            </div>
          </>
        )}
      </fieldset>

      <fieldset className={styles.card} disabled={launchLocked}>
        <legend className={styles.subtitle}>Message de lancement</legend>
        {launchLocked && <p className={styles.hint}>Déjà envoyé : il ne se modifie plus.</p>}
        <label className={styles.check}>
          <input type="checkbox" checked={launch.enabled} onChange={(e) => setLaunch({ enabled: e.target.checked })} />
          Envoyer une notification (ou un e-mail) à tous les joueurs
        </label>
        {launch.enabled && (
          <>
            <label className={styles.field}>
              Jour d&apos;envoi (le matin : 9h en hiver, 10h en été)
              <input type="date" className={styles.control} value={launch.date} onChange={(e) => setLaunch({ date: e.target.value })} />
            </label>
            <label className={styles.field}>
              Titre
              <input className={styles.control} value={launch.title} maxLength={80} onChange={(e) => setLaunch({ title: e.target.value })} />
            </label>
            <label className={styles.field}>
              Texte
              <textarea className={styles.control} rows={4} value={launch.body} maxLength={600} onChange={(e) => setLaunch({ body: e.target.value })} />
            </label>
            <p className={styles.hint}>Aperçu</p>
            <div className={styles.preview}>
              <p className={styles.subtitle}>{launch.title}</p>
              <p className={styles.previewText}>{launch.body}</p>
            </div>
          </>
        )}
      </fieldset>

      <fieldset className={styles.card}>
        <legend className={styles.subtitle}>Présentation dans les règles</legend>
        <label className={styles.field}>
          Texte (vide : aucun)
          <textarea
            className={styles.control}
            rows={5}
            value={presentation}
            maxLength={2000}
            onChange={(e) => onChange({ ...value, presentation: e.target.value })}
          />
        </label>
      </fieldset>
    </>
  );
}
