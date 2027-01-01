const API_URL = "https://api.hardcover.app/v1/graphql";
export const HARDCOVER_TOKEN_KEY = "hardcover_api_key";

export interface HardcoverBook {
  titolo: string;
  autore: string | null;
  letto: boolean;
  rating: number | null;
  data_fine_libro: string | null;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: { message: string }[];
}

const MAX_RATE_LIMIT_RETRIES = 3;

interface RateLimitBucket {
  name: string;
  parameters: Record<string, string>;
}

function parseRateLimitBuckets(header: string | null): RateLimitBucket[] {
  if (!header) return [];
  return header.split(",").map((entry) => {
    const [rawName, ...rawParameters] = entry.split(";");
    const parameters: Record<string, string> = {};
    for (const rawParameter of rawParameters) {
      const separator = rawParameter.indexOf("=");
      if (separator < 0) {
        parameters[rawParameter.trim()] = "";
      } else {
        parameters[rawParameter.slice(0, separator).trim()] = rawParameter
          .slice(separator + 1)
          .trim();
      }
    }
    return {
      name: (rawName ?? "").trim().replace(/^"|"$/g, ""),
      parameters,
    };
  });
}

function rateLimitWait(response: Response) {
  const currentBuckets = parseRateLimitBuckets(response.headers.get("RateLimit"));
  const policyBuckets = parseRateLimitBuckets(response.headers.get("RateLimit-Policy"));
  const minutePolicy = policyBuckets.find((bucket) => bucket.parameters["burst"] !== undefined);
  const minuteBucket =
    currentBuckets.find((bucket) => bucket.name === minutePolicy?.name) ??
    currentBuckets.find((bucket) => bucket.name.toLowerCase() !== "daily");
  if (Number(minuteBucket?.parameters["r"]) !== 0) return 0;

  const seconds = Number(minuteBucket?.parameters["t"]);
  return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : 0;
}

function dailyRateLimitExhausted(response: Response) {
  const dailyBucket = parseRateLimitBuckets(response.headers.get("RateLimit")).find(
    (bucket) => bucket.name.toLowerCase() === "daily",
  );
  return Number(dailyBucket?.parameters["r"]) === 0;
}

let hardcoverRequestQueue: Promise<void> = Promise.resolve();
let nextHardcoverRequestAt = 0;

export function normalizeHardcoverToken(token: string) {
  return token.trim().replace(/^Bearer\s+/i, "").trim();
}

export function getHardcoverToken(): string {
  if (typeof window === "undefined") return "";
  return normalizeHardcoverToken(window.localStorage.getItem(HARDCOVER_TOKEN_KEY) ?? "");
}

function rateLimitDelay(response: Response, retry: number) {
  const retryAfter = response.headers.get("Retry-After")?.trim();
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);

    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - Date.now());
  }
  return 1000 * 2 ** retry;
}

async function fetchHardcover(
  token: string,
  query: string,
  variables: Record<string, unknown> | undefined,
  retry: number,
) {
  const previousRequest = hardcoverRequestQueue;
  let releaseRequest = () => {};
  hardcoverRequestQueue = new Promise<void>((resolve) => {
    releaseRequest = () => resolve();
  });
  await previousRequest;

  try {
    const wait = nextHardcoverRequestAt - Date.now();
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    if (nextHardcoverRequestAt <= Date.now()) nextHardcoverRequestAt = 0;

    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${normalizeHardcoverToken(token)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, ...(variables ? { variables } : {}) }),
    });
    const responseTime = Date.now();
    const retryWait = response.status === 429 ? rateLimitDelay(response, retry) : 0;
    // Only schedule a pause when Hardcover asked for one; otherwise a stale timestamp
    // would make the next request wait for no reason.
    const pause = Math.max(rateLimitWait(response), retryWait);
    if (pause > 0) {
      nextHardcoverRequestAt = Math.max(nextHardcoverRequestAt, responseTime + pause);
    }
    return response;
  } finally {
    releaseRequest();
  }
}

/** Hardcover rejected the token: it is wrong, expired or lacks the needed permissions. */
export class HardcoverAuthError extends Error {
  constructor() {
    super(
      "Hardcover ha rifiutato il token: è scaduto, non valido o senza i permessi necessari. Creane uno nuovo su Hardcover e salvalo nelle Impostazioni.",
    );
    this.name = "HardcoverAuthError";
  }
}

async function graphql<T>(token: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  for (let retry = 0; ; retry++) {
    const response = await fetchHardcover(token, query, variables, retry);

    if (response.status === 429) {
      if (dailyRateLimitExhausted(response)) {
        throw new Error("Hai esaurito il limite giornaliero dell'API Hardcover. Riprova dopo il reset.");
      }
      if (retry === MAX_RATE_LIMIT_RETRIES) {
        throw new Error("Hardcover continua a limitare le richieste. Riprova tra poco.");
      }
      continue;
    }

    if (response.status === 401 || response.status === 403) throw new HardcoverAuthError();

    let result: GraphQLResponse<T>;
    try {
      result = (await response.json()) as GraphQLResponse<T>;
    } catch {
      throw new Error(`Hardcover ha risposto con HTTP ${response.status}`);
    }
    if (!response.ok) {
      throw new Error(result.errors?.[0]?.message ?? `Hardcover ha risposto con HTTP ${response.status}`);
    }
    if (result.errors?.length) throw new Error(result.errors.map((error) => error.message).join("; "));
    if (!result.data) throw new Error("Risposta GraphQL di Hardcover senza dati");
    return result.data;
  }
}

interface SearchResult {
  id?: number | string;
  book_id?: number | string;
  document?: { id?: number | string };
}

interface SearchData {
  search?: { ids?: (number | string)[]; results?: SearchResult[] };
}

interface HardcoverEdition {
  id: number;
  title: string | null;
  language?: { language?: string | null } | null;
}

interface HardcoverCatalogBook {
  id: number;
  title: string;
  editions?: HardcoverEdition[];
}

interface HardcoverBookData {
  books_by_pk?: HardcoverCatalogBook | null;
}

export class HardcoverBookNotFoundError extends Error {
  constructor(searchQuery: string) {
    super(`Non ho trovato "${searchQuery}" su Hardcover`);
    this.name = "HardcoverBookNotFoundError";
  }
}

interface WishlistUserBook {
  book_id: number;
  edition_id: number | null;
  book?: { title?: string | null } | null;
  edition?: { title?: string | null } | null;
}

interface UserBook {
  id: number;
  user_book_reads?: { id: number }[];
}

interface MeLibraryData<T> {
  me?: { user_books?: T[] | null } | { user_books?: T[] | null }[] | null;
}

interface MutationResult {
  error?: string | null;
}

function assertMutationSucceeded(result: MutationResult | null | undefined) {
  if (!result) throw new Error("Hardcover non ha restituito l'esito della mutation");
  if (result.error) throw new Error(result.error);
}

function getMeUserBooks<T>(data: MeLibraryData<T>): T[] {
  const me = Array.isArray(data.me) ? data.me[0] : data.me;
  if (!Array.isArray(me?.user_books)) {
    throw new Error("Hardcover non ha restituito la libreria dell'account autenticato");
  }
  return me.user_books;
}

function localDate(value: string) {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function normalizeHardcoverTitle(title: string) {
  return title
    .toLowerCase()
    .replace(/\p{P}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function searchHardcoverBookId(token: string, query: string) {
  const searchData = await graphql<SearchData>(
    token,
    `query SearchBook($query: String!) {
      search(query: $query, query_type: "Book", per_page: 1) { ids results }
    }`,
    { query },
  );
  const search = searchData.search;
  if (!search) throw new Error("Risposta di ricerca Hardcover non valida");
  const firstResult = search.results?.[0];
  const rawBookId =
    search.ids?.[0] ?? firstResult?.id ?? firstResult?.book_id ?? firstResult?.document?.id;
  const bookId = Number(rawBookId);
  return Number.isSafeInteger(bookId) && bookId > 0 ? bookId : null;
}

async function findHardcoverBookId(token: string, searchQuery: string, title: string) {
  const bookId = await searchHardcoverBookId(token, searchQuery);
  if (bookId !== null) return bookId;

  if (title !== searchQuery) {
    const titleMatch = await searchHardcoverBookId(token, title);
    if (titleMatch !== null) return titleMatch;
  }

  throw new HardcoverBookNotFoundError(title);
}

async function getHardcoverBook(token: string, bookId: number) {
  const bookData = await graphql<HardcoverBookData>(
    token,
    `query HardcoverBook($bookId: Int!) {
      books_by_pk(id: $bookId) {
        id
        title
        editions {
          id
          title
          language { language }
        }
      }
    }`,
    { bookId },
  );
  const found = bookData.books_by_pk;
  if (!found) throw new Error(`Dettagli del libro ${bookId} non trovati su Hardcover`);

  return {
    id: found.id,
    title: found.title,
    italianEdition: found.editions?.find(
      (edition) => edition.language?.language?.trim().toLowerCase() === "italian",
    ),
  };
}

async function findHardcoverBook(token: string, searchQuery: string, title: string) {
  const bookId = await findHardcoverBookId(token, searchQuery, title);
  return getHardcoverBook(token, bookId);
}

/** Search and update only the single book involved in the user's action. */
export async function syncBookToHardcover(
  book: HardcoverBook,
  token: string,
  syncFinishDate = false,
): Promise<void> {
  const searchQuery = `${book.titolo} ${book.autore ?? ""}`.trim();
  const hardcoverBook = await findHardcoverBook(token, searchQuery, book.titolo);
  const bookId = hardcoverBook.id;

  const existingData = await graphql<MeLibraryData<UserBook>>(
    token,
    `query FindUserBook($bookId: Int!) {
      me {
        user_books(where: { book_id: { _eq: $bookId } }) { id }
      }
    }`,
    { bookId },
  );
  const existing = getMeUserBooks(existingData)[0];
  const statusId = book.letto ? 3 : 1;
  const ratingField = book.rating === null ? "" : `, rating: ${book.rating}`;
  const editionField = hardcoverBook.italianEdition?.id
    ? `, edition_id: ${hardcoverBook.italianEdition.id}`
    : "";

  if (existing) {
    const data = await graphql<{ update_user_book: MutationResult }>(
      token,
      `mutation UpdateUserBook {
        update_user_book(id: ${existing.id}, object: { status_id: ${statusId}${ratingField}${editionField} }) {
          error
          user_book { id }
        }
      }`,
    );
    assertMutationSucceeded(data.update_user_book);
  } else {
    const data = await graphql<{ insert_user_book: MutationResult }>(
      token,
      `mutation InsertUserBook {
        insert_user_book(object: { book_id: ${bookId}, status_id: ${statusId}${ratingField}${editionField} }) {
          error
          user_book { id }
        }
      }`,
    );
    assertMutationSucceeded(data.insert_user_book);
  }

  if (syncFinishDate && book.letto) {
    const userBookData = await graphql<MeLibraryData<UserBook>>(
      token,
      `query FindReadToUpdate($bookId: Int!) {
        me {
          user_books(where: { book_id: { _eq: $bookId } }) {
            id
            user_book_reads(order_by: { id: desc }, limit: 1) { id }
          }
        }
      }`,
      { bookId },
    );
    const userBook = getMeUserBooks(userBookData)[0];
    if (!userBook) throw new Error(`Libro "${book.titolo}" non presente nella libreria Hardcover`);
    const readId = userBook.user_book_reads?.[0]?.id;
    const finishedAt = book.data_fine_libro ? localDate(book.data_fine_libro) : null;
    if (readId) {
      const data = await graphql<{ update_user_book_read: MutationResult }>(
        token,
        `mutation UpdateFinishDate {
          update_user_book_read(id: ${readId}, object: { finished_at: ${finishedAt ? `"${finishedAt}"` : "null"} }) {
            error
            user_book_read { id }
          }
        }`,
      );
      assertMutationSucceeded(data.update_user_book_read);
    } else if (finishedAt) {
      const data = await graphql<{ insert_user_book_read: MutationResult }>(
        token,
        `mutation InsertFinishDate {
          insert_user_book_read(user_book_id: ${userBook.id}, user_book_read: { finished_at: "${finishedAt}" }) {
            error
            user_book_read { id }
          }
        }`,
      );
      assertMutationSucceeded(data.insert_user_book_read);
    }
  }
}

export async function syncMissingToHardcoverWishlist(
  books: Pick<HardcoverBook, "titolo" | "autore">[],
  token: string,
): Promise<{ added: number; skipped: number; notFound: number }> {
  if (books.length === 0) return { added: 0, skipped: 0, notFound: 0 };

  const wishlist = await graphql<MeLibraryData<WishlistUserBook>>(
    token,
    `query WantToReadWishlist {
      me {
        user_books(where: { status_id: { _eq: 1 } }) {
          book_id
          edition_id
          book { title }
          edition { title }
        }
      }
    }`,
  );
  const wishlistBooks = getMeUserBooks(wishlist);

  const existingBookIds = new Set(wishlistBooks.map((entry) => entry.book_id));
  const existingTitles = new Set(
    wishlistBooks
      .flatMap((entry) => [entry.book?.title, entry.edition?.title])
      .filter((title): title is string => Boolean(title))
      .map(normalizeHardcoverTitle)
      .filter(Boolean),
  );
  let added = 0;
  let skipped = 0;
  let notFound = 0;

  for (const book of books) {
    const normalizedLocalTitle = normalizeHardcoverTitle(book.titolo);
    if (existingTitles.has(normalizedLocalTitle)) {
      skipped++;
      continue;
    }

    const searchQuery = `${book.titolo} ${book.autore ?? ""}`.trim();
    let bookId: number;
    try {
      bookId = await findHardcoverBookId(token, searchQuery, book.titolo);
    } catch (error) {
      if (error instanceof HardcoverBookNotFoundError) {
        notFound++;
        continue;
      }
      throw error;
    }
    if (existingBookIds.has(bookId)) {
      skipped++;
      continue;
    }

    const found = await getHardcoverBook(token, bookId);
    const editionField = found.italianEdition?.id ? `, edition_id: ${found.italianEdition.id}` : "";
    const result = await graphql<{ insert_user_book: MutationResult }>(
      token,
      `mutation AddMissingWishlistBook {
        insert_user_book(object: { book_id: ${found.id}, status_id: 1${editionField} }) {
          error
          user_book { id }
        }
      }`,
    );
    assertMutationSucceeded(result.insert_user_book);
    existingBookIds.add(found.id);
    for (const title of [found.title, found.italianEdition?.title]) {
      if (!title) continue;
      const normalizedTitle = normalizeHardcoverTitle(title);
      if (normalizedTitle) existingTitles.add(normalizedTitle);
    }
    added++;
  }

  return { added, skipped, notFound };
}
