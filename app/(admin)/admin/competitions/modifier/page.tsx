import { redirect } from "next/navigation";
import { ActiveAnnouncements } from "@/components/admin/drafts/ActiveAnnouncements";
import { ActiveProgramEditor } from "@/components/admin/drafts/ActiveProgramEditor";
import { defaultAnnouncements } from "@/lib/announcements/content";
import { getActiveAnnouncements, getActiveProgram, getDraftTeams } from "@/lib/queries/admin-drafts";

export default async function EditCompetitionPage() {
  const [program, teams] = await Promise.all([getActiveProgram(), getDraftTeams()]);
  if (!program) redirect("/admin/competitions");
  // Seulement pour une compétition lancée avec le parcours.
  const announcements = await getActiveAnnouncements(program.id);
  return (
    <>
      <ActiveProgramEditor program={program} teams={teams} />
      {announcements && (
        <ActiveAnnouncements
          competitionId={program.id}
          type={program.type}
          initial={announcements.content ?? defaultAnnouncements(program.type, program.name)}
          sent={announcements.sent}
        />
      )}
    </>
  );
}
