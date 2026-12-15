import { describe, expect, it } from "vitest";
import { laterReadAt, readReceiptFor } from "./readReceipt";

const base = { isDirect: true, isOwn: true, isTeamMessage: false, createdAt: "2026-12-15T10:00:00Z" };

describe("readReceiptFor", () => {
  it("aucune coche hors fil privé", () => {
    expect(readReceiptFor({ ...base, isDirect: false, peerReadAt: "2026-12-15T11:00:00Z" })).toBeNull();
  });
  it("aucune coche sous le message de quelqu'un d'autre", () => {
    expect(readReceiptFor({ ...base, isOwn: false, peerReadAt: null })).toBeNull();
  });
  it("grise tant que l'autre n'a rien lu", () => {
    expect(readReceiptFor({ ...base, peerReadAt: null })).toBe("sent");
  });
  it("grise si le repère précède le message", () => {
    expect(readReceiptFor({ ...base, peerReadAt: "2026-12-15T09:59:59Z" })).toBe("sent");
  });
  it("bleue si le repère égale ou suit le message", () => {
    expect(readReceiptFor({ ...base, peerReadAt: "2026-12-15T10:00:00Z" })).toBe("read");
    expect(readReceiptFor({ ...base, peerReadAt: "2026-12-15T10:05:00Z" })).toBe("read");
  });
  it("un admin voit la coche des messages d'un autre admin (boîte partagée)", () => {
    expect(readReceiptFor({ ...base, isOwn: false, isTeamMessage: true, peerReadAt: null })).toBe("sent");
  });
});

describe("laterReadAt", () => {
  it("ne recule jamais", () => {
    expect(laterReadAt("2026-12-15T10:00:00Z", "2026-12-15T09:00:00Z")).toBe("2026-12-15T10:00:00Z");
    expect(laterReadAt("2026-12-15T10:00:00Z", "2026-12-15T11:00:00Z")).toBe("2026-12-15T11:00:00Z");
    expect(laterReadAt(null, "2026-12-15T11:00:00Z")).toBe("2026-12-15T11:00:00Z");
    expect(laterReadAt("2026-12-15T11:00:00Z", null)).toBe("2026-12-15T11:00:00Z");
  });
});
