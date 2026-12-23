import { afterEach, describe, expect, it, vi } from "vitest";
import {
  advanceTourProgress,
  isTourHoldingPopups,
  isTourPendingFrom,
  markTourShownThisVisit,
  subscribeTourStorage,
  writeTourProgress,
  previousTourIndex,
  parseTourProgress,
  resolveTourStartIndex,
  serializeTourProgress,
  TOUR_DISABLED_KEY,
  TOUR_STORAGE_KEY,
  type TourProgress,
} from "./state";
import { tourStepMatchesRoute, visibleTourSteps, type TourStep } from "./steps";

describe("clés", () => {
  it("clé versionnée et coupe-circuit e2e", () => {
    expect(TOUR_STORAGE_KEY).toBe("tour:play:v1");
    expect(TOUR_DISABLED_KEY).toBe("tour:disabled");
  });
});

describe("parseTourProgress / serializeTourProgress", () => {
  it("rien de stocké : neuf", () => {
    expect(parseTourProgress(null)).toEqual({ status: "new" });
  });

  it("terminé, passé, étape en cours", () => {
    expect(parseTourProgress("done")).toEqual({ status: "done" });
    expect(parseTourProgress("skipped")).toEqual({ status: "skipped" });
    expect(parseTourProgress("step:match-winner")).toEqual({ status: "in-progress", stepId: "match-winner" });
  });

  it("valeur illisible : neuf", () => {
    expect(parseTourProgress("")).toEqual({ status: "new" });
    expect(parseTourProgress("step:")).toEqual({ status: "new" });
    expect(parseTourProgress("3")).toEqual({ status: "new" });
  });

  it("aller-retour", () => {
    const cases: TourProgress[] = [
      { status: "done" },
      { status: "skipped" },
      { status: "in-progress", stepId: "tab-results" },
    ];
    for (const progress of cases) {
      expect(parseTourProgress(serializeTourProgress(progress))).toEqual(progress);
    }
    expect(serializeTourProgress({ status: "new" })).toBeNull();
  });
});

describe("resolveTourStartIndex", () => {
  const stepIds = ["a", "b", "c"];
  const base = { disabled: false, stepIds };

  it("neuf : première étape", () => {
    expect(resolveTourStartIndex({ ...base, progress: { status: "new" } })).toBe(0);
  });

  it("terminé ou passé : rien", () => {
    expect(resolveTourStartIndex({ ...base, progress: { status: "done" } })).toBeNull();
    expect(resolveTourStartIndex({ ...base, progress: { status: "skipped" } })).toBeNull();
  });

  it("en cours : reprend à l'étape mémorisée", () => {
    expect(resolveTourStartIndex({ ...base, progress: { status: "in-progress", stepId: "c" } })).toBe(2);
  });

  it("étape mémorisée disparue : reprend au début", () => {
    expect(resolveTourStartIndex({ ...base, progress: { status: "in-progress", stepId: "zz" } })).toBe(0);
  });

  it("coupe-circuit ou aucune étape : rien", () => {
    expect(resolveTourStartIndex({ ...base, disabled: true, progress: { status: "new" } })).toBeNull();
    expect(resolveTourStartIndex({ disabled: false, stepIds: [], progress: { status: "new" } })).toBeNull();
  });
});

describe("advanceTourProgress", () => {
  it("étape suivante, puis terminé après la dernière", () => {
    expect(advanceTourProgress(0, ["a", "b"])).toEqual({ status: "in-progress", stepId: "b" });
    expect(advanceTourProgress(1, ["a", "b"])).toEqual({ status: "done" });
  });
});

describe("étapes", () => {
  const steps: TourStep[] = [
    { id: "a", route: "/play", target: "x", kind: "info", title: "A", body: "" },
    {
      id: "cup",
      route: "/play",
      target: "bracket-entry",
      kind: "info",
      title: "Cup",
      body: "",
      when: (context) => context.bracketAvailable,
    },
    { id: "nav", route: "*", target: "tab-bar", kind: "action", title: "Nav", body: "", advanceOn: "tour:winner-picked" },
  ];
  const context = { isGuest: false, hasLeagues: false, bracketAvailable: false };

  it("filtre les étapes conditionnelles", () => {
    expect(visibleTourSteps(steps, context).map((s) => s.id)).toEqual(["a", "nav"]);
    expect(visibleTourSteps(steps, { ...context, bracketAvailable: true }).map((s) => s.id)).toEqual([
      "a",
      "cup",
      "nav",
    ]);
  });

  it("route exacte ou joker", () => {
    expect(tourStepMatchesRoute(steps[0], "/play")).toBe(true);
    expect(tourStepMatchesRoute(steps[0], "/play/results")).toBe(false);
    expect(tourStepMatchesRoute(steps[2], "/ranking")).toBe(true);
  });
});

describe("isTourPendingFrom (les popups attendent la fin du guide)", () => {
  it("guide neuf ou en cours : les popups attendent", () => {
    expect(isTourPendingFrom(null, false)).toBe(true);
    expect(isTourPendingFrom("step:tab-results", false)).toBe(true);
  });

  it("guide fini, passé ou coupé (e2e) : les popups passent", () => {
    expect(isTourPendingFrom("done", false)).toBe(false);
    expect(isTourPendingFrom("skipped", false)).toBe(false);
    expect(isTourPendingFrom(null, true)).toBe(false);
  });
});

describe("previousTourIndex (bouton « Retour »)", () => {
  const ids = ["a", "b", "bracket", "c", "leagues", "d"];
  const none = new Set<string>();

  it("étape précédente, aucune avant la première", () => {
    expect(previousTourIndex(3, ids, none)).toBe(2);
    expect(previousTourIndex(1, ids, none)).toBe(0);
    expect(previousTourIndex(0, ids, none)).toBeNull();
  });

  it("saute en reculant les étapes facultatives sautées en avançant", () => {
    const skipped = new Set(["bracket", "leagues"]);
    expect(previousTourIndex(3, ids, skipped)).toBe(1);
    expect(previousTourIndex(5, ids, skipped)).toBe(3);
  });

  it("aucune étape restante si toutes celles d'avant sont sautées", () => {
    expect(previousTourIndex(1, ids, new Set(["a"]))).toBeNull();
  });

  it("l'avancement mémorisé suit le retour", () => {
    const back = previousTourIndex(4, ids, none);
    expect(back).toBe(3);
    const progress: TourProgress = { status: "in-progress", stepId: ids[back ?? 0] };
    expect(serializeTourProgress(progress)).toBe("step:c");
    expect(resolveTourStartIndex({ disabled: false, progress: parseTourProgress("step:c"), stepIds: ids })).toBe(3);
  });
});

describe("popups : le guide d'abord, les annonces à la visite suivante", () => {
  function storage(): Storage {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    } as Storage;
  }

  afterEach(() => vi.unstubAllGlobals());

  it("retenues tant que le guide est à faire, puis jusqu'à la fin de la visite où il a été montré", () => {
    const localStorage = storage();
    vi.stubGlobal("window", { localStorage, sessionStorage: storage() });
    expect(isTourHoldingPopups()).toBe(true);
    const sessionStorage = storage();
    vi.stubGlobal("window", { localStorage, sessionStorage, addEventListener() {}, removeEventListener() {} });
    const listener = vi.fn();
    const unsubscribe = subscribeTourStorage(listener);
    markTourShownThisVisit();
    expect(listener).toHaveBeenCalledTimes(1);
    writeTourProgress({ status: "done" });
    expect(isTourHoldingPopups()).toBe(true);
    unsubscribe();
    // Visite suivante : nouvel onglet, même appareil.
    vi.stubGlobal("window", { localStorage, sessionStorage: storage() });
    expect(isTourHoldingPopups()).toBe(false);
  });

  it("guide déjà fait avant cette visite : rien n'attend", () => {
    const localStorage = storage();
    localStorage.setItem("tour:play:v1", "done");
    vi.stubGlobal("window", { localStorage, sessionStorage: storage() });
    expect(isTourHoldingPopups()).toBe(false);
  });
});
