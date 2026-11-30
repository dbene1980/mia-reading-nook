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

interface CurrentUserData {
  me?: { id?: number | string };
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

function localDate(value: string) {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Search and update only the single book involved in the user's action. */
export async function syncBookToHardcover(
  book: HardcoverBook,
  token: string,
  syncFinishDate = false,
): Promise<void> {
  const searchQuery = `${book.titolo} ${book.autore ?? ""}`.trim();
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
    throw new Error(`Non ho trovato "${book.titolo}" su Hardcover`);
  }

  const currentUserData = await graphql<CurrentUserData>(token, "query CurrentUser { me { id } }");
  const userId = Number(currentUserData.me?.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error("Non è stato possibile identificare l'account Hardcover");
  }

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

  if (existing) {
    const data = await graphql<{ update_user_book: MutationResult }>(
      token,
      `mutation UpdateUserBook {
        update_user_book(id: ${existing.id}, object: { status_id: ${statusId}${ratingField} }) {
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
        insert_user_book(user_book: { book_id: ${bookId}, status_id: ${statusId}${ratingField} }) {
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
