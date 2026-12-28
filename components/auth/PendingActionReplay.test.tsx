// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { PENDING_ACTION_KEY } from "@/lib/auth/pendingAction";
import { PendingActionReplay } from "./PendingActionReplay";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/lib/funnel/track", () => ({ trackFunnel: vi.fn() }));

function store(type: string, closesAt: number) {
  window.localStorage.setItem(
    PENDING_ACTION_KEY,
    JSON.stringify({ type, returnUrl: "/play", payload: { closesAt }, createdAt: Date.now() }),
  );
}

describe("PendingActionReplay", () => {
  beforeEach(() => {
    replace.mockClear();
    window.localStorage.clear();
  });
  afterEach(cleanup);

  it("heure passée : mène à Jouer avec l'annonce, une seule fois", () => {
    store("bracket", Date.now() - 1);
    render(<PendingActionReplay lateOnly />);
    expect(replace).toHaveBeenCalledWith("/play?tard=bracket");
    expect(window.localStorage.getItem(PENDING_ACTION_KEY)).toBeNull();
  });

  it("heure non passée : lateOnly n'y touche pas, /bienvenue ramène", () => {
    store("predict", Date.now() + 60_000);
    render(<PendingActionReplay lateOnly />);
    expect(replace).not.toHaveBeenCalled();
    render(<PendingActionReplay />);
    expect(replace).toHaveBeenCalledWith("/play?reprise=predict");
  });
});
