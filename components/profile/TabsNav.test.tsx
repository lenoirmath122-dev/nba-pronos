// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StatsTabsNav } from "@/components/stats/StatsTabsNav";
import { ProfileTabsNav } from "./ProfileTabsNav";

// Retour arrière : l'onglet touché ne doit pas rester en « Chargement… ».

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={String(href)} {...props}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));

afterEach(cleanup);

const tabs = [
  { key: "a", label: "Alpha" },
  { key: "b", label: "Beta" },
];

describe.each([
  ["profil", (active: string) => <ProfileTabsNav active={active} tabs={tabs} />],
  ["stats", (active: string) => <StatsTabsNav active={active} tabs={tabs} basePath="/x=" />],
])("onglets %s", (_name, nav) => {
  const state = () => screen.getByText("Beta").className;

  it("oublie l'onglet touché dès que l'onglet actif change, retour compris", () => {
    const { rerender } = render(nav("a"));
    const rest = state();
    fireEvent.click(screen.getByText("Beta"));
    expect(state()).not.toBe(rest);
    rerender(nav("b"));
    rerender(nav("a"));
    expect(state()).toBe(rest);
    expect(screen.queryByText("Chargement…")).toBeNull();
  });
});
