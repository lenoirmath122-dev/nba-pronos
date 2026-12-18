import { describe, expect, it } from "vitest";
import { mergeSettings, planSettings } from "./settings";

const cur = { night_journal: false, theme_key: "default", night_journal_settings: { autoPublish: false, alertMail: true } };

describe("réglages du Journal", () => {
  it("fusionne le jsonb : les clés du Lot 4 sont conservées", () => {
    expect(mergeSettings({ alertMail: true, other: 3 }, true)).toEqual({ alertMail: true, other: 3, autoPublish: true });
    expect(mergeSettings(null, true)).toEqual({ autoPublish: true });
    expect(mergeSettings([1], false)).toEqual({ autoPublish: false });
  });

  it("n'écrit que ce qui change", () => {
    expect(planSettings(cur, { enabled: false, themeKey: "default", autoPublish: false })).toEqual({ ok: true, columns: {} });
    expect(planSettings(cur, { enabled: true })).toEqual({ ok: true, columns: { night_journal: true } });
    expect(planSettings(cur, { autoPublish: true })).toEqual({ ok: true, columns: { night_journal_settings: { autoPublish: true, alertMail: true } } });
  });

  it("refuse un thème inconnu", () => {
    expect(planSettings(cur, { themeKey: "noel" })).toEqual({ ok: false, error: "Thème inconnu." });
    expect(planSettings(cur, { themeKey: "christmas" })).toEqual({ ok: true, columns: { theme_key: "christmas" } });
  });
});
