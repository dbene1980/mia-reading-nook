import { useNavigate } from "@tanstack/react-router";
import { Loader2, RefreshCw, WandSparkles } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { FIELD_LABEL, lookupMissingData, missingFields, type EnrichField } from "@/lib/book-enrich";
import type { Book } from "@/lib/books";
import { useBookMutations } from "@/lib/books-data";
import { getHardcoverToken, syncBookToHardcover } from "@/lib/hardcover";
import { cn } from "@/lib/utils";

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Operazione non riuscita";
}

const CARD_BUTTON =
  "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line/60 bg-surface/60 text-muted-foreground transition-colors hover:border-gold hover:bg-gold/10 hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-default disabled:opacity-60";

/** Per-book actions: fill this book's empty fields from the web, and send this book to Hardcover. */
export function BookQuickActions({ book, variant }: { book: Book; variant: "card" | "row" }) {
  const { fillEmptyFields } = useBookMutations();
  const navigate = useNavigate();
  const [filling, setFilling] = useState(false);
  const [syncing, setSyncing] = useState(false);

  async function fill(event: MouseEvent) {
    event.stopPropagation();
    if (missingFields(book).length === 0) {
      toast.info(`"${book.titolo}" ha già tutti i dati`);
      return;
    }
    setFilling(true);
    try {
      const found = await lookupMissingData(book);
      const written = await fillEmptyFields(book.id, found);
      if (written === 0) {
        toast.warning(`Nessun dato trovato per "${book.titolo}"`);
      } else {
        const labels = (Object.keys(found) as EnrichField[]).map((field) => FIELD_LABEL[field]);
        toast.success(`"${book.titolo}": aggiunti ${labels.join(", ")}`);
      }
    } catch (e) {
      toast.error(`Ricerca dati non riuscita: ${errorMessage(e)}`);
    } finally {
      setFilling(false);
    }
  }

  async function sync(event: MouseEvent) {
    event.stopPropagation();
    let token = "";
    try {
      token = getHardcoverToken();
    } catch {
      // Storage blocked: handled below as a missing token.
    }
    if (!token) {
      toast.error("Per usare Hardcover salva il tuo token nelle Impostazioni", {
        action: { label: "Impostazioni", onClick: () => void navigate({ to: "/impostazioni" }) },
      });
      return;
    }
    setSyncing(true);
    try {
      await syncBookToHardcover(book, token, book.letto);
      toast.success(`"${book.titolo}" aggiornato su Hardcover`);
    } catch (e) {
      toast.error(`Hardcover: ${errorMessage(e)}`);
    } finally {
      setSyncing(false);
    }
  }

  const fillLabel = `Completa dati mancanti di "${book.titolo}"`;
  const syncLabel = `Sincronizza "${book.titolo}" con Hardcover`;
  const fillIcon = filling ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />;
  const syncIcon = syncing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />;

  if (variant === "row") {
    return (
      <>
        <Button size="sm" variant="ghost" onClick={(e) => void fill(e)} disabled={filling} aria-label={fillLabel} title="Completa dati mancanti">
          {fillIcon} <span className="hidden lg:inline">Completa dati</span>
        </Button>
        <Button size="sm" variant="ghost" onClick={(e) => void sync(e)} disabled={syncing} aria-label={syncLabel} title="Sincronizza con Hardcover">
          {syncIcon} <span className="hidden lg:inline">Hardcover</span>
        </Button>
      </>
    );
  }

  return (
    <>
      <button type="button" onClick={(e) => void fill(e)} disabled={filling} aria-label={fillLabel} title="Completa dati mancanti" className={cn(CARD_BUTTON)}>
        {fillIcon}
      </button>
      <button type="button" onClick={(e) => void sync(e)} disabled={syncing} aria-label={syncLabel} title="Sincronizza con Hardcover" className={cn(CARD_BUTTON)}>
        {syncIcon}
      </button>
    </>
  );
}
