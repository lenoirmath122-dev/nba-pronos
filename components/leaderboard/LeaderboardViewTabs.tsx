import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { leaderboardHref, type LeaderboardView } from "@/lib/leaderboard/href";

// Onglets Semaine / Saison du Classement. La ligue active est conservée.
export function LeaderboardViewTabs({ active, leagueId }: { active: LeaderboardView; leagueId: string | null }) {
  return (
    <SegmentedTabs
      label="Vue du classement"
      inset
      tabs={[
        { href: leaderboardHref({ vue: "semaine", ligue: leagueId }), label: "Semaine", active: active === "semaine" },
        { href: leaderboardHref({ vue: "general", ligue: leagueId }), label: "Saison", active: active === "general" },
      ]}
    />
  );
}
