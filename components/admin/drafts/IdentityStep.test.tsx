// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyPayload, type DraftPayload } from "@/lib/drafts/schema";
import { IdentityStep, type StepProps } from "./steps";

vi.mock("@/lib/actions/admin-weekly-theme", () => ({ saveWeeklyTheme: vi.fn(), unpublishWeeklyTheme: vi.fn() }));
afterEach(cleanup);

const base = emptyPayload("2027-01-01");

function show(identity: Partial<DraftPayload["identity"]>) {
  const update = vi.fn();
  const payload = { ...base, identity: { ...base.identity, ...identity } };
  const props = { type: "DAILY_MATCH", payload, update } as unknown as StepProps;
  render(<IdentityStep {...props} name="Test" setName={vi.fn()} />);
  return { update, identity: payload.identity };
}

describe("IdentityStep : Journal de la nuit", () => {
  it("éteint par défaut, sans proposer la publication automatique", () => {
    const { update, identity } = show({});
    expect(screen.queryByLabelText("Publier le Journal automatiquement")).toBeNull();
    fireEvent.click(screen.getByLabelText("Journal de la nuit"));
    expect(update).toHaveBeenCalledWith({ identity: { ...identity, nightJournal: true } });
  });

  it("éteindre le Journal éteint aussi la publication automatique", () => {
    const { update, identity } = show({ nightJournal: true, nightJournalAutoPublish: true });
    fireEvent.click(screen.getByLabelText("Journal de la nuit"));
    expect(update).toHaveBeenCalledWith({ identity: { ...identity, nightJournal: false, nightJournalAutoPublish: false } });
  });
});
