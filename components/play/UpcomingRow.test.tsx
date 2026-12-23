// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { saveMatchPredictionDraft, validateMatchPrediction } from "@/lib/actions/matches";
import type { UpcomingMatchRow } from "@/lib/queries/play";
import { UpcomingRow } from "./UpcomingRow";

// Textes de la carte de match selon l'état : rien choisi, vainqueur seul,
// complet, brouillon enregistré (complet ou sans écart), validé.

const auth = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/actions/matches", () => ({
  saveMatchPredictionDraft: vi.fn(async () => ({ success: true })),
  validateMatchPrediction: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/lib/hooks/useUnsavedGuard", () => ({
  useUnsavedGuard: () => ({ markDirty: () => {}, clearDirty: () => {} }),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => () => {} }));
vi.mock("@/components/ui/ValidatedDialog", () => ({ useValidatedDialog: () => () => {} }));
vi.mock("@/components/auth/AuthGateProvider", () => ({
  useIsAuthenticated: () => auth.value,
  useRequireAuth: () => () => {},
}));
vi.mock("./MatchBetZone", () => ({ MatchBetZone: () => null }));
vi.mock("./OthersOnMatch", () => ({ OthersOnMatch: () => null }));
vi.mock("./ParticipationTrigger", () => ({ ParticipationTrigger: () => null }));
vi.mock("./TeamDetailsButton", () => ({ TeamDetailsButton: () => null }));

afterEach(cleanup);

const HOME = { id: "home", abbreviation: "CLE", name: "Cleveland Cavaliers" };
const AWAY = { id: "away", abbreviation: "PHI", name: "Philadelphia 76ers" };

function match(overrides: Partial<UpcomingMatchRow> = {}): UpcomingMatchRow {
  return {
    isLocked: false,
    matchId: "m1",
    seriesId: "s1",
    scheduledAt: "2099-01-01T00:30:00Z",
    daily: null,
    homeTeam: HOME,
    awayTeam: AWAY,
    homeForm: null,
    awayForm: null,
    myWinnerTeamId: null,
    myMargin: null,
    viewStatus: "TODO",
    predictedCount: 0,
    eligibleCount: 1,
    isRevealed: false,
    others: [],
    absentees: [],
    betsWithoutProno: [],
    betSlot: { mode: "PER_MATCH", hasBetOnThisMatch: false },
    bet: null,
    ...overrides,
  } as UpcomingMatchRow;
}

const show = (overrides?: Partial<UpcomingMatchRow>) =>
  render(<UpcomingRow match={match(overrides)} maxBetPoints={15} />);
const button = (name: string | RegExp) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const pickHome = () => fireEvent.click(button(HOME.name)!);
const plus = () => fireEvent.click(button("Augmenter l'écart")!);

describe("carte de match : textes selon l'état", () => {
  it("rien choisi : l'étape 2 est visible, inactive, sans stepper ni bouton", () => {
    show();
    expect(screen.getByText("1 · Ton vainqueur")).toBeTruthy();
    expect(screen.getByRole("group", { name: "2 · Écart de points" })).toBeTruthy();
    expect(screen.getByText("Choisis d’abord ton vainqueur.")).toBeTruthy();
    expect(screen.getByText("Cavaliers")).toBeTruthy();
    expect(screen.getByText("76ers")).toBeTruthy();
    expect(button("Augmenter l'écart")).toBeNull();
    expect(button(/^Valider/)).toBeNull();
  });

  it("légende des traits seulement quand des traits sont affichés", () => {
    show();
    expect(screen.queryByText(/^Traits :/)).toBeNull();
    cleanup();
    show({ homeForm: { last5: ["V", "D"] } as UpcomingMatchRow["homeForm"] });
    expect(screen.getByText("Traits : cinq derniers matchs, vert gagné, rouge perdu.")).toBeTruthy();
  });

  it("vainqueur seul : question sur l'écart, bouton grisé avec sa raison", () => {
    show();
    pickHome();
    expect(screen.getByText("Les Cavaliers gagnent de combien ?")).toBeTruthy();
    const validate = button("Valider mon prono")!;
    expect(validate.disabled).toBe(true);
    const reason = screen.getByText("Choisis un écart pour pouvoir valider.");
    expect(validate.getAttribute("aria-describedby")).toBe(reason.id);
    expect(button(/^Écart de points : pas encore choisi/)).toBeTruthy();
  });

  it("complet : le bouton et la confirmation reprennent le prono (singulier à 1)", () => {
    show();
    pickHome();
    plus();
    expect(button("Valider : CLE bat PHI de 1 pt")!.disabled).toBe(false);
    expect(screen.queryByText("Choisis un écart pour pouvoir valider.")).toBeNull();
    plus();
    fireEvent.click(button("Valider : CLE bat PHI de 2 pts")!);
    const dialog = screen.getByRole("alertdialog", { name: "CLE bat PHI de 2 pts ?" });
    expect(dialog.textContent).toContain("Une fois validé, ton prono ne change plus. Tu verras alors ceux des autres.");
    expect(button("Oui, je valide")).toBeTruthy();
    fireEvent.click(button("Revenir")!);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("écart saisi au clavier : annoncé avec son libellé, le focus revient sur la valeur", () => {
    show();
    pickHome();
    fireEvent.click(button(/^Écart de points/)!);
    const input = screen.getByRole("spinbutton", { name: "Écart de points, de 1 à 50" });
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(document.activeElement).toBe(button("Écart de points : 12 points. Saisir au pavé numérique"));
    expect(button("Valider : CLE bat PHI de 12 pts")).toBeTruthy();
  });

  it("brouillon complet : il comptera, avec l'heure ; le message se tait si la saisie change", () => {
    show({ myWinnerTeamId: HOME.id, myMargin: 5, viewStatus: "READY" });
    expect(screen.getByText("Brouillon enregistré.").parentElement!.textContent).toBe(
      "Brouillon enregistré. Même sans validation, il comptera au coup d’envoi, à 01:30. D’ici là, tu peux le changer.",
    );
    plus();
    expect(screen.queryByText("Brouillon enregistré.")).toBeNull();
  });

  it("brouillon sans écart : il ne comptera pas", () => {
    show({ myWinnerTeamId: AWAY.id, viewStatus: "INCOMPLETE" });
    expect(screen.getByText("Brouillon enregistré.").parentElement!.textContent).toContain(
      "Ajoute l’écart pour que ton prono compte.",
    );
    expect(screen.getByText("Les 76ers gagnent de combien ?")).toBeTruthy();
  });

  it("validé : plus d'étapes ni de boutons", () => {
    show({ myWinnerTeamId: HOME.id, myMargin: 5, viewStatus: "VALIDATED" });
    expect(screen.queryByText("1 · Ton vainqueur")).toBeNull();
    expect(screen.queryByText("2 · Écart de points")).toBeNull();
    expect(button(/^Valider|brouillon/)).toBeNull();
    expect(screen.queryByText("Brouillon enregistré.")).toBeNull();
  });
});

describe("carte de match : brouillon automatique", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.mocked(saveMatchPredictionDraft).mockReset();
    vi.mocked(validateMatchPrediction).mockReset();
  });
  beforeEach(() => {
    vi.mocked(saveMatchPredictionDraft).mockClear();
    vi.mocked(validateMatchPrediction).mockClear();
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("enregistre 700 ms après le dernier changement, avec la dernière valeur", async () => {
    vi.useFakeTimers();
    vi.mocked(saveMatchPredictionDraft).mockResolvedValue({ success: true });
    show();
    pickHome();
    await wait(400);
    plus();
    plus();
    await wait(699);
    expect(saveMatchPredictionDraft).not.toHaveBeenCalled();
    await wait(1);
    expect(saveMatchPredictionDraft).toHaveBeenCalledTimes(1);
    expect(saveMatchPredictionDraft).toHaveBeenCalledWith({ matchId: "m1", predictedWinnerTeamId: "home", predictedMargin: 2 });
    expect(screen.getByRole("status").textContent).toContain("Brouillon enregistré.");
    expect(validateMatchPrediction).not.toHaveBeenCalled();
    expect(button("Garder en brouillon")).toBeNull();
  });

  it("échec : erreur visible et « Garder en brouillon » pour réessayer", async () => {
    vi.useFakeTimers();
    vi.mocked(saveMatchPredictionDraft).mockResolvedValue({ success: false, error: "Ce match est déjà verrouillé." });
    show();
    pickHome();
    await wait(700);
    expect(screen.getByRole("status").textContent).toBe("Ce match est déjà verrouillé.");
    vi.mocked(saveMatchPredictionDraft).mockResolvedValue({ success: true });
    fireEvent.click(button("Garder en brouillon")!);
    await wait(0);
    expect(screen.getByRole("status").textContent).toContain("Brouillon enregistré.");
  });

  it("« Oui, je valide » avant le délai : écrit d'abord, puis valide", async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    vi.mocked(saveMatchPredictionDraft).mockImplementation(async () => {
      order.push("brouillon");
      return { success: true };
    });
    vi.mocked(validateMatchPrediction).mockImplementation(async () => {
      order.push("validation");
      return { success: true };
    });
    show();
    pickHome();
    plus();
    fireEvent.click(button("Valider : CLE bat PHI de 1 pt")!);
    fireEvent.click(button("Oui, je valide")!);
    await wait(0);
    expect(order).toEqual(["brouillon", "validation"]);
  });

  it("invité : aucune écriture", async () => {
    vi.useFakeTimers();
    auth.value = false;
    show();
    pickHome();
    plus();
    await wait(2000);
    auth.value = true;
    expect(saveMatchPredictionDraft).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("");
  });
});

describe("carte de match : pastille d'état", () => {
  it("suit la saisie à l'écran, même si le serveur n'a pas encore été relu", () => {
    show({ myWinnerTeamId: HOME.id, viewStatus: "INCOMPLETE" });
    expect(screen.getByText("incomplet")).toBeTruthy();
    plus();
    expect(screen.getByText("prêt")).toBeTruthy();
    expect(screen.queryByText("incomplet")).toBeNull();
  });

  it("rien choisi : pas de pastille ; vainqueur seul : incomplet", () => {
    show();
    expect(screen.queryByText("incomplet")).toBeNull();
    pickHome();
    expect(screen.getByText("incomplet")).toBeTruthy();
  });
});
