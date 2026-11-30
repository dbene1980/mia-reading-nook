import { afterEach, describe, expect, it, vi } from "vitest";

import { getHardcoverToken, syncBookToHardcover } from "@/lib/hardcover";

function response(data: unknown) {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

describe("Hardcover API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("removes a pasted Bearer prefix from the saved token", () => {
    window.localStorage.setItem("hardcover_api_key", "  Bearer secret-token  ");

    expect(getHardcoverToken()).toBe("secret-token");
  });

  it("searches only the requested book and inserts it with the correct status and rating", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ search: { results: [{ id: 123 }] } }))
      .mockResolvedValueOnce(response({ me: { id: 4 } }))
      .mockResolvedValueOnce(response({ user_books: [] }))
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
    expect(insertRequest.query).toContain("status_id: 3, rating: 5");
  });

  it("updates the existing book and its finish date without adding another library entry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ search: { results: [{ id: 123 }] } }))
      .mockResolvedValueOnce(response({ me: { id: 4 } }))
      .mockResolvedValueOnce(response({ user_books: [{ id: 7 }] }))
      .mockResolvedValueOnce(response({ update_user_book: { error: null, user_book: { id: 7 } } }))
      .mockResolvedValueOnce(response({ user_books: [{ id: 7, user_book_reads: [{ id: 9 }] }] }))
      .mockResolvedValueOnce(response({ update_user_book_read: { error: null, user_book_read: { id: 9 } } }));
    vi.stubGlobal("fetch", fetchMock);

    await syncBookToHardcover(
      { titolo: "Dune", autore: null, letto: true, rating: null, data_fine_libro: "2026-03-04T20:00:00.000Z" },
      "token",
      true,
    );

    expect(fetchMock).toHaveBeenCalledTimes(6);
    const updateRequest = JSON.parse(fetchMock.mock.calls[3]?.[1]?.body as string) as { query: string };
    expect(updateRequest.query).toContain("update_user_book(id: 7, object: { status_id: 3 })");
    expect(updateRequest.query).not.toContain("rating:");
    const dateRequest = JSON.parse(fetchMock.mock.calls[5]?.[1]?.body as string) as { query: string };
    expect(dateRequest.query).toContain('finished_at: "2026-03-04"');
  });
});
