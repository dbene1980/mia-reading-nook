import { describe, expect, it } from "vitest";

import { buildOpenLibraryCoverSearchUrl, parseCoverCandidates } from "@/lib/open-library";

describe("Cover search on Open Library", () => {
  it("searches by title and author with 5 results", () => {
    const url = new URL(buildOpenLibraryCoverSearchUrl("Il nome della rosa", "Umberto Eco"));
    expect(url.origin + url.pathname).toBe("https://openlibrary.org/search.json");
    expect(url.searchParams.get("title")).toBe("Il nome della rosa");
    expect(url.searchParams.get("author")).toBe("Umberto Eco");
    expect(url.searchParams.get("limit")).toBe("5");
  });

  it("leaves out the author when it is empty", () => {
    const url = new URL(buildOpenLibraryCoverSearchUrl("Solo titolo", "  "));
    expect(url.searchParams.has("author")).toBe(false);
  });

  it("builds the medium cover URL from cover_i and skips results without a cover", () => {
    const list = parseCoverCandidates({
      docs: [{ title: "A" }, { title: "B", cover_i: 42 }, { title: "C", cover_i: 42 }, { title: "D", cover_i: 7 }],
    });
    expect(list.map((c) => c.url)).toEqual([
      "https://covers.openlibrary.org/b/id/42-M.jpg",
      "https://covers.openlibrary.org/b/id/7-M.jpg",
    ]);
  });
});
