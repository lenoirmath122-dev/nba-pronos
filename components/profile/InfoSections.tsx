import Link from "next/link";
import { ReplayTourButton } from "@/components/tour/ReplayTourButton";
import styles from "./profileShared.module.css";
import { ConsentSettingsLink } from "@/components/consent/ConsentSettingsLink";
import { isNbaCupPrizeVisible } from "@/lib/competitions/nbaCupPrize";

export function DataSection() {
  return (
    <section className={`${styles.section} glass-card`}>
      <p className={styles.fieldLabel}>
        Télécharge une copie de tes données personnelles (profil, pronostics de match, bracket, pronos perso, badges, palmarès
        hebdo, mentions dans la popup du lundi, messages de chat, signalements de bug, ligues).
      </p>
      <p className={styles.fieldLabel}>
        C&apos;est un fichier (format JSON) à garder ou à transmettre : il n&apos;est pas fait pour être lu à l&apos;écran.
      </p>
      <a href="/api/account/export" className={styles.actionButton}>
        Télécharger mes données
      </a>
      <Link href="/profile/danger" className={`${styles.actionButton} ${styles.actionDanger}`}>
        Supprimer mon compte
      </Link>
    </section>
  );
}

export function HelpSection() {
  return (
    <section className={`${styles.section} glass-card`}>
      <Link href="/chat?canal=equipe" className={styles.actionButton}>
        Écrire à l&apos;équipe
      </Link>
      <Link href="/regles" className={styles.actionButton}>
        Règles du jeu
      </Link>
      <ReplayTourButton className={styles.actionButton} />
    </section>
  );
}

export function LegalSection() {
  return (
    <section className={`${styles.section} glass-card`}>
      <Link href="/mentions-legales" className={styles.helpLink}>
        Mentions légales
      </Link>
      <Link href="/confidentialite" className={styles.helpLink}>
        Politique de confidentialité
      </Link>
      <Link href="/cgu" className={styles.helpLink}>
        Conditions générales d&apos;utilisation
      </Link>
      <ConsentSettingsLink className={styles.helpLink} />
      {isNbaCupPrizeVisible() && (
        <Link href="/reglement-nba-cup" className={styles.helpLink}>
          Règlement NBA Cup
        </Link>
      )}
    </section>
  );
}
