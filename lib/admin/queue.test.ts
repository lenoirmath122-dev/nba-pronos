import { describe, expect, it } from "vitest";
import { parsePos, pickQueueIndex, queueUrl } from "./queue";

describe("file une carte à la fois", () => {
  const ids = ["a", "b", "c"];
  it("betId prime, sinon rang modulo la longueur", () => {
    expect(pickQueueIndex(ids, "c", 0)).toBe(2);
    expect(pickQueueIndex(ids, "deja-traite", 1)).toBe(1);
    expect(pickQueueIndex(ids, undefined, 3)).toBe(0);
    expect(pickQueueIndex([], undefined, 2)).toBe(0);
  });

  it("parsePos ignore les valeurs invalides", () => {
    expect(parsePos("2")).toBe(2);
    expect(parsePos("-1")).toBe(0);
    expect(parsePos("abc")).toBe(0);
    expect(parsePos(null)).toBe(0);
  });

  it("queueUrl omet les valeurs vides ou nulles", () => {
    expect(queueUrl("/q", { pos: 0, betId: undefined })).toBe("/q");
    expect(queueUrl("/q", { pos: 2, betId: "x" })).toBe("/q?pos=2&betId=x");
  });
});
