// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusRequestedTitle, requestTitleFocus } from "./titleFocus";

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("focusRequestedTitle", () => {
  it("attend le titre de la page demandée puis lui donne le focus", () => {
    vi.useFakeTimers();
    requestTitleFocus("/profile/theme");
    expect(focusRequestedTitle("/play")).toBeUndefined();
    focusRequestedTitle("/profile/theme");
    vi.advanceTimersByTime(200);
    document.body.innerHTML = "<h1>Thème</h1>";
    vi.advanceTimersByTime(100);
    expect(document.activeElement?.textContent).toBe("Thème");
    expect(focusRequestedTitle("/profile/theme")).toBeUndefined();
  });
});
