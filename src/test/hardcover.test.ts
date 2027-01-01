import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getHardcoverToken,
  normalizeHardcoverTitle,
  syncBookToHardcover,
  syncMissingToHardcoverWishlist,
} from "@/lib/hardcover";

function response(data: unknown) {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

function catalogBook(id: number, title: string, editionId = 20, editionTitle = `${title} Italian edition`) {
  return {
    books_by_pk: {
      id,
      title,
      editions: [
        { id: editionId, title: editionTitle, language: { language: "Italian" } },
        { id: editionId + 1, title: `${title} English edition`, language: { language: "English" } },
      ],
    },
  };
}

describe("Hardcover API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it("removes a pasted Bearer prefix from the saved token", () => {
    window.localStorage.setItem("hardcover_api_key", "  Bearer secret-token  ");

    expect(getHardcoverToken()).toBe("secret-token");
  });

  it("explains that the token must be replaced when Hardcover answers 401", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      syncBookToHardcover(
        { titolo: "Dune", autore: null, letto: false, rating: null, data_fine_libro: null },
        "expired",
      ),
    ).rejects.toThrow(/rifiutato il token/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("normalizes titles to lowercase without punctuation", () => {
    expect(normalizeHardcoverTitle("L'Été — 2026!")).toBe("lété 2026");
  });

  it("retries rate-limited requests after the Retry-After delay", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "2" } }),
      )
      .mockResolvedValueOnce(response({ search: { results: [{ id: 123 }] } }))
      .mockResolvedValueOnce(response(catalogBook(123, "Dune", 321)))
      .mockResolvedValueOnce(response({ me: [{ user_books: [{ id: 7 }] }] }))
      .mockResolvedValueOnce(response({ update_user_book: { error: null, user_book: { id: 7 } } }));
    vi.stubGlobal("fetch", fetchMock);

    const sync = syncBookToHardcover(
      { titolo: "Dune", autore: null, letto: false, rating: null, data_fine_libro: null },
      "token",
    );

    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(sync).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("waits for the per-minute limit to refill before sending another request", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { search: { results: [{ id: 123 }] } } }),
          {
            status: 200,
            headers: {
              "RateLimit": '"Free";r=0;t=2, "daily";r=4999;t=3600',
              "RateLimit-Policy": '"Free";q=60;w=60;burst=10, "daily";q=5000;w=86400',
            },
          },
        ),
      )
      .mockResolvedValueOnce(response(catalogBook(123, "Dune", 321)))
      .mockResolvedValueOnce(response({ me: [{ user_books: [{ id: 7 }] }] }))
      .mockResolvedValueOnce(response({ update_user_book: { error: null, user_book: { id: 7 } } }));
    vi.stubGlobal("fetch", fetchMock);

    const sync = syncBookToHardcover(
      { titolo: "Dune", autore: null, letto: false, rating: null, data_fine_libro: null },
      "token",
    );

    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(sync).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("reports when Hardcover's daily API limit is exhausted", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 429,
        headers: {
          "RateLimit": '"daily";r=0;t=3600',
          "RateLimit-Policy": '"Free";q=60;w=60;burst=10, "daily";q=5000;w=86400',
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      syncBookToHardcover(
        { titolo: "Dune", autore: null, letto: false, rating: null, data_fine_libro: null },
        "token",
      ),
    ).rejects.toThrow("Hai esaurito il limite giornaliero");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("searches only the requested book and inserts it with the correct status and rating", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ search: { results: [{ id: 123 }] } }))
      .mockResolvedValueOnce(response(catalogBook(123, "Dune", 321)))
      .mockResolvedValueOnce(response({ me: [{ user_books: [] }] }))
      .mockResolvedValueOnce(response({ insert_user_book: { error: null, user_book: { id: 5 } } }));
    vi.stubGlobal("fetch", fetchMock);

    await syncBookToHardcover(
      { titolo: "Dune", autore: "Frank Herbert", letto: true, rating: 5, data_fine_libro: null },
      "Bearer secret-token",
    );

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const firstRequest = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      query: string;
      variables: { query: string };
    };
    expect(firstRequest.query).toContain('query_type: "Book", per_page: 1');
    expect(firstRequest.variables.query).toBe("Dune Frank Herbert");
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: "Bearer secret-token",
      "Content-Type": "application/json",
    });
    const insertRequest = JSON.parse(fetchMock.mock.calls[3]?.[1]?.body as string) as { query: string };
    expect(insertRequest.query).toContain("insert_user_book(object: { book_id: 123");
    expect(insertRequest.query).toContain("status_id: 3, rating: 5");
    expect(insertRequest.query).toContain("edition_id: 321");
  });

  it("updates the existing book and its finish date without adding another library entry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ search: { results: [{ id: 123 }] } }))
      .mockResolvedValueOnce(response(catalogBook(123, "Dune", 321)))
      .mockResolvedValueOnce(response({ me: [{ user_books: [{ id: 7 }] }] }))
      .mockResolvedValueOnce(response({ update_user_book: { error: null, user_book: { id: 7 } } }))
      .mockResolvedValueOnce(
        response({ me: [{ user_books: [{ id: 7, user_book_reads: [{ id: 9 }] }] }] }),
      )
      .mockResolvedValueOnce(response({ update_user_book_read: { error: null, user_book_read: { id: 9 } } }));
    vi.stubGlobal("fetch", fetchMock);

    await syncBookToHardcover(
      { titolo: "Dune", autore: null, letto: true, rating: null, data_fine_libro: "2026-03-04T20:00:00.000Z" },
      "token",
      true,
    );

    expect(fetchMock).toHaveBeenCalledTimes(6);
    const updateRequest = JSON.parse(fetchMock.mock.calls[3]?.[1]?.body as string) as { query: string };
    expect(updateRequest.query).toContain(
      "update_user_book(id: 7, object: { status_id: 3, edition_id: 321 })",
    );
    expect(updateRequest.query).not.toContain("rating:");
    const dateRequest = JSON.parse(fetchMock.mock.calls[5]?.[1]?.body as string) as { query: string };
    expect(dateRequest.query).toContain('finished_at: "2026-03-04"');
  });

  it("skips wishlist books matched by ID or normalized main/edition title and inserts only missing books", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          me: [
            {
              user_books: [
                {
                  book_id: 201,
                  edition_id: 10,
                  book: { title: "Existing main" },
                  edition: { title: "Existing edition" },
                },
                {
                  book_id: 999,
                  edition_id: 11,
                  book: { title: "Different main" },
                  edition: { title: "Punctuation: Tale!" },
                },
              ],
            },
          ],
        }),
      )
      .mockResolvedValueOnce(response({ search: { results: [{ id: 201 }] } }))
      .mockResolvedValueOnce(response({ search: { results: [{ id: 303 }] } }))
      .mockResolvedValueOnce(response(catalogBook(303, "Brand New", 330)))
      .mockResolvedValueOnce(response({ insert_user_book: { error: null, user_book: { id: 15 } } }))
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncMissingToHardcoverWishlist(
      [
        { titolo: "Different local title", autore: null },
        { titolo: "punctuation tale", autore: null },
        { titolo: "Existing main", autore: null },
        { titolo: "Brand New", autore: "A. Writer" },
        { titolo: "Brand New", autore: "A. Writer" },
      ],
      "token",
    );

    expect(result).toEqual({ added: 1, skipped: 4, notFound: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const wishlistRequest = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as { query: string };
    expect(wishlistRequest.query).toContain("user_books(where: { status_id: { _eq: 1 } })");
    const addRequest = JSON.parse(fetchMock.mock.calls[4]?.[1]?.body as string) as { query: string };
    expect(addRequest.query).toContain("insert_user_book(object: { book_id: 303");
    expect(addRequest.query).toContain("book_id: 303, status_id: 1, edition_id: 330");
  });

  it("continues adding other books when a search has no match", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ me: [{ user_books: [] }] }))
      .mockResolvedValueOnce(response({ search: { ids: [], results: [] } }))
      .mockResolvedValueOnce(response({ search: { ids: [], results: [] } }))
      .mockResolvedValueOnce(response({ search: { ids: [303], results: [] } }))
      .mockResolvedValueOnce(response(catalogBook(303, "Available Book", 330)))
      .mockResolvedValueOnce(response({ insert_user_book: { error: null, user_book: { id: 15 } } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncMissingToHardcoverWishlist(
      [
        { titolo: "Dungeon Crawler Carl", autore: "Matt Dinniman" },
        { titolo: "Available Book", autore: null },
      ],
      "token",
    );

    expect(result).toEqual({ added: 1, skipped: 0, notFound: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(6);
    const titleFallback = JSON.parse(fetchMock.mock.calls[2]?.[1]?.body as string) as {
      variables: { query: string };
    };
    expect(titleFallback.variables.query).toBe("Dungeon Crawler Carl");
    const addRequest = JSON.parse(fetchMock.mock.calls[5]?.[1]?.body as string) as { query: string };
    expect(addRequest.query).toContain("insert_user_book(object: { book_id: 303");
    expect(addRequest.query).toContain("book_id: 303, status_id: 1, edition_id: 330");
  });
});
