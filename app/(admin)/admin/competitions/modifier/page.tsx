import { redirect } from "next/navigation";
import { ActiveProgramEditor } from "@/components/admin/drafts/ActiveProgramEditor";
import { getActiveProgram, getDraftTeams } from "@/lib/queries/admin-drafts";

export default async function EditCompetitionPage() {
  const [program, teams] = await Promise.all([getActiveProgram(), getDraftTeams()]);
  if (!program) redirect("/admin/competitions");
  return <ActiveProgramEditor program={program} teams={teams} />;
}
