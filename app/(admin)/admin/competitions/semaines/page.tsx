import Link from "next/link";
import { WeeklyThemeEditor } from "@/components/admin/WeeklyThemeEditor";
import { getAdminWeeks } from "@/lib/queries/admin-weekly-theme";
import { weekRangeLabel } from "@/lib/weeklyTheme/week";
import styles from "./page.module.css";

// Semaines habillées de la compétition en cours : une semaine choisie par
// ?semaine=YYYY-MM-DD (lundi qui la clôt), la semaine en cours par défaut.

const STATUS_LABEL = { NONE: "vide", TO_COMPLETE: "à compléter", DRAFT: "brouillon", PUBLISHED: "publiée" } as const;

export default async function AdminWeeksPage({ searchParams }: { searchParams: Promise<{ semaine?: string }> }) {
  const { semaine } = await searchParams;
  const data = await getAdminWeeks();

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Semaines</h1>
      {!data ? (
        <p className={styles.empty}>Aucune compétition en cours.</p>
      ) : "error" in data ? (
        <p className={styles.empty}>{data.error}</p>
      ) : (
        <Weeks data={data} selected={semaine} />
      )}
    </div>
  );
}

function Weeks({ data, selected }: { data: Exclude<Awaited<ReturnType<typeof getAdminWeeks>>, null | { error: string }>; selected?: string }) {
  const week = data.weeks.find((w) => w.weekEndDate === selected) ?? data.weeks[0];
  return (
    <>
      <nav className={styles.weeks} aria-label="Choisir une semaine">
        {data.weeks.map((w) => (
          <Link
            key={w.weekEndDate}
            href={`/admin/competitions/semaines?semaine=${w.weekEndDate}`}
            className={styles.week}
            aria-current={w.weekEndDate === week.weekEndDate ? "true" : undefined}
          >
            {weekRangeLabel(w.weekEndDate)}
            <span className={styles.status}>{STATUS_LABEL[w.status]}</span>
          </Link>
        ))}
      </nav>
      {week.status === "TO_COMPLETE" && (
        <p className={styles.empty}>
          Saisie reprise de ton brouillon, pas encore enregistrée ici. Il faut un nom, une question et une équipe, puis
          « Publier » ou « Enregistrer le brouillon ».
        </p>
      )}
      <WeeklyThemeEditor key={week.weekEndDate} week={week} teams={data.teams} />
    </>
  );
}
