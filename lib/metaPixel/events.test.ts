import { describe, expect, it } from "vitest";
import { parsePixelEvents } from "./events";

describe("parsePixelEvents", () => {
  it("garde les événements connus, sans doublon", () => {
    expect(parsePixelEvents("CompleteRegistration,FirstProno,CompleteRegistration")).toEqual([
      "CompleteRegistration",
      "FirstProno",
    ]);
  });

  it("décode la virgule encodée et ignore l'inconnu", () => {
    expect(parsePixelEvents("FirstProno%2CPurchase%2Cemail%40x.fr")).toEqual(["FirstProno"]);
  });

  it("vide ou absent : rien", () => {
    expect(parsePixelEvents(undefined)).toEqual([]);
    expect(parsePixelEvents("")).toEqual([]);
  });
});
