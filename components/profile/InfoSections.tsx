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
        hebdo, mentions dans la popup du lundi, messages de chat, signalements de bug, ligues) au format JSON.
      </p>
      <a href="/api/account/export" className={styles.helpLink}>
        Télécharger mes données
      </a>
    </section>
  );
}

export function HelpSection() {
  return (
    <section className={`${styles.section} glass-card`}>
      <Link href="/chat?canal=equipe" className={styles.helpLink}>
        Écrire à l&apos;équipe
      </Link>
      <Link href="/regles" className={styles.helpLink}>
        Règles du jeu
      </Link>
      <ReplayTourButton />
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
