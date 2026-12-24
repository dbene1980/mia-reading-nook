/** Book lookup uses the same first catalogues as missing-data completion. */
import { searchAppleBooks } from "./apple-books";
import { searchGoogleBooks, type GoogleBookResult } from "./google-books";
import { searchOpenLibrary } from "./open-library";

export type BookSearchSource = "apple" | "google" | "openlibrary";

export interface BookSearchOutcome {
  source: BookSearchSource;
  results: GoogleBookResult[];
}

type Searcher = (query: string, signal?: AbortSignal) => Promise<GoogleBookResult[]>;

function isAbort(e: unknown) {
  return (e as Error | null)?.name === "AbortError";
}

export async function searchBooks(
  query: string,
  signal?: AbortSignal,
  engines: { apple: Searcher; google: Searcher; openLibrary: Searcher } = {
    apple: (q, s) => searchAppleBooks(q, null, s),
    google: searchGoogleBooks,
    openLibrary: searchOpenLibrary,
  },
): Promise<BookSearchOutcome> {
  const q = query.trim();
  if (!q) return { source: "apple", results: [] };
  const catalogues: [BookSearchSource, Searcher][] = [
    ["apple", engines.apple],
    ["openlibrary", engines.openLibrary],
    ["google", engines.google],
  ];
  let lastError: unknown;
  let answered = false;
  for (const [source, search] of catalogues) {
    signal?.throwIfAborted();
    try {
      const results = await search(q, signal);
      signal?.throwIfAborted();
      answered = true;
      if (results.length > 0) return { source, results };
    } catch (e) {
      if (isAbort(e) || signal?.aborted) throw e;
      lastError = e;
    }
  }
  // "Not found" is different from every catalogue being unavailable.
  if (!answered) throw lastError;
  return { source: "google", results: [] };
}
