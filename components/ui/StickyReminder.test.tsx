// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScreenHeader } from "./ScreenHeader";

type Entry = { isIntersecting: boolean; boundingClientRect: { height: number } };
let notify: (entries: Entry[]) => void;
let observed: Element | null;

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: Entry[]) => void) {
        notify = callback;
      }
      observe(element: Element) {
        observed = element;
      }
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("en-tête compact", () => {
  it("n'apparaît qu'une fois le grand en-tête passé", () => {
    const { container } = render(<ScreenHeader title="Classement" subtitle="Christmas Cup" />);
    const shown = () => container.querySelector("[data-shown]");
    expect(observed).toBe(screen.getByRole("banner"));
    expect(shown()).toBeNull();

    act(() => notify([{ isIntersecting: false, boundingClientRect: { height: 75 } }]));
    expect(shown()?.textContent).toBe("ClassementChristmas Cup");

    act(() => notify([{ isIntersecting: true, boundingClientRect: { height: 75 } }]));
    expect(shown()).toBeNull();
  });

  it("reste caché dans une section repliée (hauteur nulle)", () => {
    const { container } = render(<ScreenHeader title="Classement" />);
    act(() => notify([{ isIntersecting: false, boundingClientRect: { height: 0 } }]));
    expect(container.querySelector("[data-shown]")).toBeNull();
  });
});
