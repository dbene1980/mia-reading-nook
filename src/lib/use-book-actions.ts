import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

import type { BookFormValues } from "@/components/library/book-form-dialog";
import type { MarkReadValues } from "@/components/library/mark-read-dialog";
import { getHardcoverToken, syncBookToHardcover, type HardcoverBook } from "./hardcover";
import { nextPosition, positionUpdates, type Book } from "./books";
import { booksQueryOptions, useBookMutations } from "./books-data";

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Operazione non riuscita";
}

function syncInBackground(book: HardcoverBook, syncFinishDate = false) {
  let token: string;
  try {
    token = getHardcoverToken();
  } catch (error) {
    toast.error(`Impossibile leggere il token Hardcover: ${errorMessage(error)}`);
    return;
  }
  if (!token) return;
  void syncBookToHardcover(book, token, syncFinishDate)
    .then(() => toast.success("Aggiornato su Hardcover"))
    .catch((error: unknown) =>
      toast.error(`Sincronizzazione Hardcover non riuscita: ${errorMessage(error)}`),
    );
}

/** Dialog state + save handlers shared by the library pages. */
export function useBookActions() {
  const { createBook, updateBook, deleteBook, setCover, savePositions } = useBookMutations();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Book | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [marking, setMarking] = useState<Book | null>(null);
  const [initial, setInitial] = useState<Partial<BookFormValues> | null>(null);

  return {
    editing,
    formOpen,
    marking,
    initial,
    openNew: () => {
      setInitial(null);
      setEditing(null);
      setFormOpen(true);
    },
    openWithValues: (values: Partial<BookFormValues>) => {
      setEditing(null);
      setInitial(values);
      setFormOpen(true);
    },
    openEdit: (book: Book) => {
      setEditing(book);
      setFormOpen(true);
    },
    setFormOpen,
    startMarkRead: (book: Book) => setMarking(book),
    closeMarkRead: () => setMarking(null),
    async save(values: BookFormValues) {
      try {
        if (editing) await updateBook(editing.id, values);
        else await createBook(values);
        if (
          !editing ||
          values.rating !== editing.rating ||
          values.data_fine_libro !== editing.data_fine_libro
        ) {
          syncInBackground(
            {
              titolo: values.titolo,
              autore: values.autore,
              letto: editing?.letto ?? false,
              rating: values.rating,
              data_fine_libro: values.data_fine_libro,
            },
            Boolean(editing && values.data_fine_libro !== editing.data_fine_libro),
          );
        }
        toast.success(editing ? "Modifiche salvate" : "Libro aggiunto");
        setFormOpen(false);
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    async saveCover(book: Book, url: string) {
      try {
        await setCover(book.id, url);
        toast.success("Copertina salvata");
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    async remove(book: Book) {
      try {
        await deleteBook(book.id);
        toast.success("Libro eliminato");
        setFormOpen(false);
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    async confirmMarkRead(values: MarkReadValues) {
      if (!marking) return;
      try {
        await updateBook(marking.id, { ...values, letto: true });
        syncInBackground({ ...marking, ...values, letto: true }, true);
        toast.success(`"${marking.titolo}" spostato in Libri letti`);
        setMarking(null);
        setFormOpen(false);
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    async reorder(books: Book[], orderedIds: string[]) {
      try {
        await savePositions(positionUpdates(books, orderedIds));
      } catch (e) {
        toast.error(`Ordine non salvato: ${errorMessage(e)}`);
      }
    },
    async markUnread(book: Book) {
      try {
        const all = qc.getQueryData<Book[]>(booksQueryOptions.queryKey) ?? [];
        await updateBook(book.id, { letto: false, posizione: nextPosition(all) });
        syncInBackground({ ...book, letto: false });
        toast.success(`"${book.titolo}" riportato in Da leggere`);
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
  };
}
