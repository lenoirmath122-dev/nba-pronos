import { describe, expect, it } from "vitest";
import { latestIso, NEWS_RECENT_MAX, parseNewsPostForm, splitNewsPosts, type NewsPost } from "./index";

const ORIGIN = "https://panierballon.fr";
const NOW = Date.parse("2026-12-28T12:00:00Z");
const form = { title: " Reprise ", body: "Ligne 1\nLigne 2", url: "" };
const post = (id: string, createdAt: string, pinnedAt: string | null = null): NewsPost => ({
  id,
  title: id,
  body: id,
  url: null,
  createdAt,
  pinnedAt,
});

describe("parseNewsPostForm", () => {
  it("nettoie et garde les retours à la ligne", () => {
    expect(parseNewsPostForm(form, ORIGIN)).toEqual({
      post: { title: "Reprise", body: "Ligne 1\nLigne 2", url: null },
    });
  });

  it("ramène une URL du site à son chemin, refuse le reste", () => {
    expect(parseNewsPostForm({ ...form, url: `${ORIGIN}/play` }, ORIGIN)).toMatchObject({ post: { url: "/play" } });
    for (const url of ["https://exemple.com", "//exemple.com", "javascript:alert(1)"]) {
      expect(parseNewsPostForm({ ...form, url }, ORIGIN)).toHaveProperty("error");
    }
  });

  it("refuse un titre ou un texte vide ou trop long", () => {
    for (const patch of [{ title: "  " }, { title: "a".repeat(81) }, { body: "" }, { body: "a".repeat(1001) }]) {
      expect(parseNewsPostForm({ ...form, ...patch }, ORIGIN)).toHaveProperty("error");
    }
  });
});

describe("splitNewsPosts", () => {
  it("garde une info épinglée même ancienne, la dernière épinglée d'abord", () => {
    const { pinned, recent } = splitNewsPosts(
      [post("a", "2026-10-01T00:00:00Z", "2026-12-01T00:00:00Z"), post("b", "2026-10-02T00:00:00Z", "2026-12-02T00:00:00Z")],
      NOW
    );
    expect(pinned.map((p) => p.id)).toEqual(["b", "a"]);
    expect(recent).toEqual([]);
  });

  it("masque les infos non épinglées trop anciennes et borne leur nombre", () => {
    const many = Array.from({ length: 8 }, (_, i) => post(`n${i}`, `2026-12-2${i}T00:00:00Z`));
    const { recent } = splitNewsPosts([post("vieille", "2026-12-01T00:00:00Z"), ...many], NOW);
    expect(recent).toHaveLength(NEWS_RECENT_MAX);
    expect(recent[0].id).toBe("n7");
    expect(recent.map((p) => p.id)).not.toContain("vieille");
  });
});

describe("latestIso", () => {
  it("compare des instants, pas du texte", () => {
    expect(latestIso(null, undefined)).toBeNull();
    expect(latestIso("2026-12-28T10:00:00Z", null, "2026-12-28T12:00:00+03:00")).toBe("2026-12-28T10:00:00Z");
  });
});
