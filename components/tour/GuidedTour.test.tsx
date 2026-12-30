// @vitest-environment jsdom
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PLAY_TOUR_STEPS, TOUR_EVENTS, TOUR_TARGETS, visibleTourSteps } from "@/lib/tour/steps";
import { resetTourProgress } from "@/lib/tour/state";
import { GuidedTour } from "./GuidedTour";

// Parcours complet du guide, aller et retour, sur de fausses pages : avec et
// sans match, avec et sans ligue, avec et sans bracket. La mise en page
// (375 / 320 px) ne se teste pas ici : jsdom ne calcule aucune taille.

const nav = vi.hoisted(() => {
  let path = "/play";
  const listeners = new Set<() => void>();
  return {
    get: () => path,
    set: (next: string) => {
      path = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => useSyncExternalStore(nav.subscribe, nav.get, nav.get),
  useRouter: () => ({ push: nav.set }),
}));
vi.mock("@/components/ui/TeamLogo", () => ({ TeamLogo: () => null }));

type Scenario = { matches: boolean; leagues: boolean; cup: boolean };

function FakePage({ matches, leagues, cup }: Scenario) {
  const path = useSyncExternalStore(nav.subscribe, nav.get, nav.get);
  const tag = (name: string) => <div data-tour={name}>{name}</div>;
  return (
    <>
      {path === "/play" ? (
        <div data-tour-page="/play" data-tour-matches={matches ? 2 : 0}>
          {tag(TOUR_TARGETS.matchBareme)}
          {tag(TOUR_TARGETS.tabResults)}
          {cup ? tag(TOUR_TARGETS.bracketEntry) : null}
          {matches ? (
            <>
              {tag(TOUR_TARGETS.matchCard)}
              {tag(TOUR_TARGETS.matchWinner)}
              {tag(TOUR_TARGETS.matchMargin)}
              {tag(TOUR_TARGETS.matchValidate)}
              {tag(TOUR_TARGETS.matchBet)}
            </>
          ) : null}
        </div>
      ) : (
        <div data-tour-page="/play/results">
          {matches ? tag(TOUR_TARGETS.resultRow) : null}
          {leagues ? tag(TOUR_TARGETS.leagueScope) : null}
        </div>
      )}
      {tag(TOUR_TARGETS.tabBar)}
    </>
  );
}

/** Par tranches : React ne lance les effets qu'à la sortie de chaque `act`. */
async function wait() {
  for (let slice = 0; slice < 8; slice++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
  }
}

async function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
  await wait();
}

async function emit(event: string) {
  act(() => void window.dispatchEvent(new CustomEvent(event)));
  await wait();
}

const title = () => screen.getByRole("dialog").querySelector("h2")?.textContent;

/** Fait le geste de l'étape (carte d'exemple ou vraie page) puis passe à la suite. */
async function forward(matches: boolean) {
  const current = title();
  if (screen.queryByRole("button", { name: "Suivant" })) return click("Suivant");
  if (screen.queryByRole("button", { name: "C'est parti" })) return click("C'est parti");
  if (screen.queryByRole("button", { name: "Plus tard" })) return click("Plus tard");
  if (current === "Tes résultats") {
    await act(async () => nav.set("/play/results"));
    await wait();
  } else if (current === "Qui gagne ?") {
    if (matches) await emit(TOUR_EVENTS.winnerPicked);
    else await click("Boston Celtics");
  } else if (current === "De combien ?") {
    if (matches) await emit(TOUR_EVENTS.marginPicked);
    else await click("Augmenter l'écart");
    if (screen.queryByRole("button", { name: "Suivant" })) await click("Suivant");
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  nav.set("/play");
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollBy = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const scenarios: Scenario[] = [true, false].flatMap((matches) =>
  [true, false].flatMap((leagues) => [true, false].map((cup) => ({ matches, leagues, cup })))
);

describe("GuidedTour : parcours aller et retour", () => {
  it.each(scenarios)("matchs $matches, ligue $leagues, bracket $cup", async (scenario) => {
    const steps = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest: false, hasLeagues: false, bracketAvailable: scenario.cup });
    render(
      <>
        <FakePage {...scenario} />
        <GuidedTour steps={steps} isGuest={false} maxBetPoints={15} />
      </>
    );
    await wait();

    const seen: string[] = [];
    for (let guard = 0; guard < 30 && screen.queryByRole("dialog"); guard++) {
      const current = title() ?? "";
      if (seen.at(-1) !== current) seen.push(current);
      if (current === "Le reste de l'appli") break;
      await forward(scenario.matches);
    }
    expect(seen).toEqual(steps.map((step) => step.title));

    const backwards = [title() ?? ""];
    while (screen.queryByRole("button", { name: "Précédent" })) {
      await click("Précédent");
      backwards.push(title() ?? "");
    }
    expect(backwards).toEqual([...seen].reverse());

    // Et de nouveau à l'aller, sans refaire les gestes.
    for (let guard = 0; guard < 30 && screen.queryByRole("dialog"); guard++) await forward(scenario.matches);
    expect(window.localStorage.getItem("tour:play:v1")).toBe("done");
  });
});

describe("GuidedTour : une fenêtre à la fois", () => {
  it("attend que le bandeau cookies soit fermé", async () => {
    const banner = document.createElement("div");
    banner.setAttribute("data-consent-banner", "");
    document.body.appendChild(banner);
    const steps = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest: true, hasLeagues: false, bracketAvailable: false });
    render(
      <>
        <FakePage matches leagues={false} cup={false} />
        <GuidedTour steps={steps} isGuest maxBetPoints={15} />
      </>
    );
    await wait();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => banner.remove());
    await wait();
    expect(title()).toBe("Bienvenue sur Panier Ballon");
  });
});

describe("GuidedTour : accueil d'un visiteur", () => {
  const steps = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest: true, hasLeagues: false, bracketAvailable: false });
  const consent = () => JSON.parse(window.localStorage.getItem("pb_consent") ?? "null")?.v ?? null;
  async function open(search = "", isGuest = true) {
    window.history.replaceState(null, "", `/play${search}`);
    render(
      <>
        <FakePage matches leagues={false} cup={false} />
        <GuidedTour steps={steps} isGuest={isGuest} maxBetPoints={15} />
      </>
    );
    await wait();
  }
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("« Découvrir le jeu » lance le guide, sans question sur les cookies hors pub", async () => {
    await open("?fbclid=abc");
    expect(title()).toBe("Bienvenue sur Panier Ballon");
    expect(screen.queryByRole("checkbox")).toBeNull();
    await click("Découvrir le jeu");
    expect(title()).toBe("Chaque soir, tes pronos");
    expect(consent()).toBeNull();
  });

  it("« Voir les matchs » ferme, et l'accueil ne revient pas", async () => {
    await open();
    await click("Voir les matchs");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem("tour:play:v1")).toBe("skipped");
  });

  it("« Revoir le guide » ne repasse pas par l'accueil", async () => {
    window.localStorage.setItem("tour:play:v1", "skipped");
    await open();
    act(() => resetTourProgress());
    await wait();
    expect(title()).toBe("Chaque soir, tes pronos");
  });

  it("joueur connecté : pas d'accueil", async () => {
    await open("", false);
    expect(title()).toBe("Chaque soir, tes pronos");
  });

  it.each([
    [false, "denied"],
    [true, "granted"],
  ])("venu d'une pub, case décochée au départ, cochée %s : %s", async (check, expected) => {
    await open("?utm_source=instagram&utm_medium=paid");
    const box = screen.getByRole<HTMLInputElement>("checkbox");
    expect(box.checked).toBe(false);
    expect(consent()).toBeNull();
    if (check) fireEvent.click(box);
    expect(consent()).toBeNull();
    await click("Voir les matchs");
    expect(consent()).toBe(expected);
  });

  it("venu d'une pub, choix déjà fait : pas de nouvelle question", async () => {
    window.localStorage.setItem("pb_consent", JSON.stringify({ v: "denied", at: Date.now() }));
    await open("?utm_medium=paid");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("GuidedTour : popup NBA Cup", () => {
  it.each([
    [true, "1"],
    [false, null],
  ])("bracket montré, marquage %s", async (marksBracketSeen, stored) => {
    window.localStorage.setItem("tour:play:v1", "step:bracket-entry");
    const steps = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest: false, hasLeagues: false, bracketAvailable: true });
    render(
      <>
        <FakePage matches leagues cup />
        <GuidedTour steps={steps} isGuest={false} maxBetPoints={15} marksBracketSeen={marksBracketSeen} />
      </>
    );
    await wait();
    expect(title()).toBe("Le bracket");
    expect(window.localStorage.getItem("tour:seen:bracket-entry")).toBe(stored);
  });
});

describe("GuidedTour : « Valider maintenant »", () => {
  const steps = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest: false, hasLeagues: false, bracketAvailable: true });
  async function openAtValidate() {
    window.localStorage.setItem("tour:play:v1", "step:match-validate");
    render(
      <>
        <FakePage matches leagues cup />
        <GuidedTour steps={steps} isGuest={false} maxBetPoints={25} />
      </>
    );
    await wait();
    expect(title()).toBe("Valider ton prono");
  }

  it("prono validé pendant qu'une fenêtre est ouverte : le guide reprend à l'étape suivante", async () => {
    await openAtValidate();
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    await wait();
    expect(screen.queryByRole("dialog")).toBeNull();
    await emit(TOUR_EVENTS.pronoValidated);
    dialog.remove();
    await wait();
    expect(title()).toBe("Ton prono perso");
  });

  it("cible disparue après coup : la bulle revient", async () => {
    await openAtValidate();
    document.querySelector(`[data-tour="${TOUR_TARGETS.matchValidate}"]`)?.removeAttribute("data-tour");
    const change = document.createElement("i");
    document.body.append(change);
    await wait();
    change.remove();
    expect(title()).toBe("Valider ton prono");
  });
});
