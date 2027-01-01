import { BookOpen, Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchBooks, type BookSearchSource } from "@/lib/book-search";
import { lookupMissingData } from "@/lib/book-enrich";
import type { GoogleBookResult } from "@/lib/google-books";

interface GoogleBooksSearchProps {
  onPick: (result: GoogleBookResult) => void;
}

export function GoogleBooksSearch({ onPick }: GoogleBooksSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GoogleBookResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [source, setSource] = useState<BookSearchSource | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function pick(result: GoogleBookResult) {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSelecting(true);
    setError(null);
    let chosen = result;
    try {
      if (!result.pagine) {
        const extra = await lookupMissingData(result, ctrl.signal);
        chosen = { ...result, ...extra };
      }
    } catch (e) {
      if (ctrl.signal.aborted || (e as Error | null)?.name === "AbortError") return;
      // Keep the found book usable even when supplementary catalogues are offline.
    } finally {
      if (abortRef.current === ctrl) setSelecting(false);
    }
    if (ctrl.signal.aborted) return;
    setPickedId(result.id);
    onPick(chosen);
    if (!chosen.pagine) setError("Libro trovato, ma il numero di pagine non è disponibile nei cataloghi: puoi inserirlo manualmente.");
  }

  async function run() {
    if (loading || selecting) return;
    const q = query.trim();
    if (!q) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    setPickedId(null);
    try {
      const out = await searchBooks(q, ctrl.signal);
      setResults(out.results);
      setSource(out.source);
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setResults(null);
      setError(e instanceof Error ? e.message : "Ricerca non riuscita.");
    } finally {
      if (abortRef.current === ctrl) setLoading(false);
    }
  }

  return (
    <div className="grid gap-3 rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="flex flex-col gap-2 min-[480px]:flex-row">
        <Input
          aria-label="Cerca un libro"
          placeholder="Cerca un titolo e premi Cerca…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void run();
            }
          }}
          className="min-w-0 flex-1"
        />
        <Button type="button" variant="secondary" className="w-full min-[480px]:w-auto" onClick={() => void run()} disabled={loading || selecting || !query.trim()}>
          {loading ? <Loader2 className="animate-spin" /> : <Search />} Cerca
        </Button>
      </div>

      {selecting && <p role="status" className="text-sm text-muted-foreground">Cerco il numero di pagine…</p>}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {results && results.length === 0 && !loading && (
        <p className="text-sm text-muted-foreground">Nessun risultato trovato.</p>
      )}

      {results && results.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Risultati da {source === "apple" ? "Apple Books" : source === "openlibrary" ? "Open Library" : "Google Books"}
        </p>
      )}

      {results && results.length > 0 && (
        <ul className="grid gap-1.5">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                disabled={selecting || loading}
                onClick={() => void pick(r)}
                className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-colors hover:bg-accent ${
                  pickedId === r.id ? "border-primary bg-accent" : "border-transparent"
                }`}
              >
                {r.copertina_url ? (
                  <img
                    src={r.copertina_url}
                    alt=""
                    loading="lazy"
                    className="h-14 w-10 shrink-0 rounded-lg object-cover shadow-sm"
                  />
                ) : (
                  <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <BookOpen className="size-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-medium leading-snug">{r.titolo}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.autore ?? "Autore sconosciuto"}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
