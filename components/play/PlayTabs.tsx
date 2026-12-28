import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { TOUR_TARGETS } from "@/lib/tour/steps";

// Les 2 onglets de "Jouer" (décision 2, SPEC_REFONTE_ONGLET_JOUER_V0_1).
export function PlayTabs({ active }: { active: "UPCOMING" | "RESULTS" }) {
  return (
    <SegmentedTabs
      label="Onglet Jouer"
      tabs={[
        { href: "/play", label: "Mes pronos", active: active === "UPCOMING" },
        {
          href: "/play/results",
          label: "Résultats",
          active: active === "RESULTS",
          tourTarget: active === "UPCOMING" ? TOUR_TARGETS.tabResults : undefined,
        },
      ]}
    />
  );
}
