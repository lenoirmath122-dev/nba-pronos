import { describe, expect, it } from "vitest";
import { isAdVisit } from "./adVisitor";

describe("isAdVisit", () => {
  it.each([
    ["?utm_source=instagram&utm_medium=paid&utm_campaign=x", undefined, true],
    ["?utm_medium=Paid_Social", undefined, true],
    ["", "source=facebook&medium=paid", true],
    // fbclid seul : aussi présent sur les liens gratuits (bio, message).
    ["?fbclid=abc", undefined, false],
    ["?utm_source=instagram&utm_medium=reel", undefined, false],
    // Un nouveau lien non payant remplace la source gardée.
    ["?utm_source=instagram&utm_medium=reel", "source=facebook&medium=paid", false],
    ["", undefined, false],
  ])("%s, cookie %s : %s", (search, cookie, expected) => {
    expect(isAdVisit(search, cookie)).toBe(expected);
  });
});
