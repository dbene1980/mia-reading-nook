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

export function normalizeHardcoverToken(token: string) {
  return token.trim().replace(/^Bearer\s+/i, "").trim();
}

export function getHardcoverToken(): string {
  if (typeof window === "undefined") return "";
  return normalizeHardcoverToken(window.localStorage.getItem(HARDCOVER_TOKEN_KEY) ?? "");
}

async function graphql<T>(token: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${normalizeHardcoverToken(token)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, ...(variables ? { variables } : {}) }),
  });
  const result = (await response.json()) as GraphQLResponse<T>;
  if (!response.ok) {
    throw new Error(result.errors?.[0]?.message ?? `Hardcover ha risposto con HTTP ${response.status}`);
  }
  if (result.errors?.length) throw new Error(result.errors.map((error) => error.message).join("; "));
  if (!result.data) throw new Error("Risposta GraphQL di Hardcover senza dati");
  return result.data;
}

interface SearchResult {
  id?: number | string;
}

interface SearchData {
  search?: { results?: SearchResult[] };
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

interface CurrentUserData {
  me?: { id?: number | string } | { id?: number | string }[] | null;
}

interface WishlistUserBook {
  book_id: number;
  edition_id: number | null;
  book?: { title?: string | null } | null;
  edition?: { title?: string | null } | null;
}

interface WishlistData {
  user_books?: WishlistUserBook[];
}

interface UserBook {
  id: number;
  user_book_reads?: { id: number }[];
}

interface UserBooksData {
  user_books?: UserBook[];
}

interface MutationResult {
  error?: string | null;
}

function assertMutationSucceeded(result: MutationResult | null | undefined) {
  if (!result) throw new Error("Hardcover non ha restituito l'esito della mutation");
  if (result.error) throw new Error(result.error);
}

function currentHardcoverUserId(data: CurrentUserData) {
  const me = Array.isArray(data.me) ? data.me[0] : data.me;
  const userId = Number(me?.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error("ID account non restituito da Hardcover: verifica che il token abbia lo scope read:me");
  }
  return userId;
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

async function findHardcoverBookId(token: string, searchQuery: string) {
  const searchData = await graphql<SearchData>(
    token,
    `query SearchBook($query: String!) {
      search(query: $query, query_type: "Book", per_page: 1) { results }
    }`,
    { query: searchQuery },
  );
  const results = searchData.search?.results;
  if (!results) throw new Error("Risposta di ricerca Hardcover non valida");
  const bookId = Number(results[0]?.id);
  if (!Number.isSafeInteger(bookId) || bookId <= 0) {
    throw new Error(`Non ho trovato "${searchQuery}" su Hardcover`);
  }
  return bookId;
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

async function findHardcoverBook(token: string, searchQuery: string) {
  const bookId = await findHardcoverBookId(token, searchQuery);
  return getHardcoverBook(token, bookId);
}

/** Search and update only the single book involved in the user's action. */
export async function syncBookToHardcover(
  book: HardcoverBook,
  token: string,
  syncFinishDate = false,
): Promise<void> {
  const searchQuery = `${book.titolo} ${book.autore ?? ""}`.trim();
  const hardcoverBook = await findHardcoverBook(token, searchQuery);
  const bookId = hardcoverBook.id;

  const currentUserData = await graphql<CurrentUserData>(token, "query CurrentUser { me { id } }");
  const userId = currentHardcoverUserId(currentUserData);

  const existingData = await graphql<UserBooksData>(
    token,
    `query FindUserBook($bookId: Int!, $userId: Int!) {
      user_books(where: { book_id: { _eq: $bookId }, user_id: { _eq: $userId } }) { id }
    }`,
    { bookId, userId },
  );
  if (!existingData.user_books) throw new Error("Risposta della libreria Hardcover non valida");
  const existing = existingData.user_books[0];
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
        insert_user_book(user_book: { book_id: ${bookId}, status_id: ${statusId}${ratingField}${editionField} }) {
          error
          user_book { id }
        }
      }`,
    );
    assertMutationSucceeded(data.insert_user_book);
  }

  if (syncFinishDate && book.letto) {
    const userBookData = await graphql<UserBooksData>(
      token,
      `query FindReadToUpdate($bookId: Int!, $userId: Int!) {
        user_books(where: { book_id: { _eq: $bookId }, user_id: { _eq: $userId } }) {
          id
          user_book_reads(order_by: { id: desc }, limit: 1) { id }
        }
      }`,
      { bookId, userId },
    );
    if (!userBookData.user_books) throw new Error("Risposta della libreria Hardcover non valida");
    const userBook = userBookData.user_books[0];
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
): Promise<{ added: number; skipped: number }> {
  if (books.length === 0) return { added: 0, skipped: 0 };

  const currentUserData = await graphql<CurrentUserData>(token, "query CurrentUser { me { id } }");
  const userId = currentHardcoverUserId(currentUserData);

  const wishlist = await graphql<WishlistData>(
    token,
    `query WantToReadWishlist($userId: Int!) {
      user_books(where: { user_id: { _eq: $userId }, status_id: { _eq: 1 } }) {
        book_id
        edition_id
        book { title }
        edition { title }
      }
    }`,
    { userId },
  );
  if (!wishlist.user_books) throw new Error("Risposta della wishlist Hardcover non valida");

  const existingBookIds = new Set(wishlist.user_books.map((entry) => entry.book_id));
  const existingTitles = new Set(
    wishlist.user_books
      .flatMap((entry) => [entry.book?.title, entry.edition?.title])
      .filter((title): title is string => Boolean(title))
      .map(normalizeHardcoverTitle)
      .filter(Boolean),
  );
  let added = 0;
  let skipped = 0;

  for (const book of books) {
    const normalizedLocalTitle = normalizeHardcoverTitle(book.titolo);
    if (existingTitles.has(normalizedLocalTitle)) {
      skipped++;
      continue;
    }

    const searchQuery = `${book.titolo} ${book.autore ?? ""}`.trim();
    const bookId = await findHardcoverBookId(token, searchQuery);
    if (existingBookIds.has(bookId)) {
      skipped++;
      continue;
    }

    const found = await getHardcoverBook(token, bookId);
    const editionField = found.italianEdition?.id ? `, edition_id: ${found.italianEdition.id}` : "";
    const result = await graphql<{ insert_user_book: MutationResult }>(
      token,
      `mutation AddMissingWishlistBook {
        insert_user_book(user_book: { book_id: ${found.id}, status_id: 1${editionField} }) {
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

  return { added, skipped };
}
