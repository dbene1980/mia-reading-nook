import { describe, expect, it, vi } from "vitest";
import { searchBooks } from "@/lib/book-search";

const result = { id: "1", titolo: "Il nome della rosa", autore: "Umberto Eco", descrizione: "Un giallo", copertina_url: null };

describe("Add-book catalogue search", () => {
  it("finds the Apple Books result used by missing-data completion", async () => {
    const engines = { apple: vi.fn().mockResolvedValue([result]), openLibrary: vi.fn(), google: vi.fn() };
    await expect(searchBooks("  Il nome della rosa  ", undefined, engines)).resolves.toEqual({ source: "apple", results: [result] });
    expect(engines.apple).toHaveBeenCalledWith("Il nome della rosa", undefined);
    expect(engines.openLibrary).not.toHaveBeenCalled();
    expect(engines.google).not.toHaveBeenCalled();
  });

  it("continues to Open Library when Apple returns zero results", async () => {
    const engines = { apple: vi.fn().mockResolvedValue([]), openLibrary: vi.fn().mockResolvedValue([result]), google: vi.fn() };
    await expect(searchBooks(result.titolo, undefined, engines)).resolves.toEqual({ source: "openlibrary", results: [result] });
    expect(engines.google).not.toHaveBeenCalled();
  });

  it("tries Google when both first catalogues are empty or unavailable", async () => {
    const engines = { apple: vi.fn().mockRejectedValue(new Error("offline")), openLibrary: vi.fn().mockResolvedValue([]), google: vi.fn().mockResolvedValue([result]) };
    await expect(searchBooks(result.titolo, undefined, engines)).resolves.toEqual({ source: "google", results: [result] });
  });

  it("returns no results only after all catalogues were tried", async () => {
    const engines = { apple: vi.fn().mockResolvedValue([]), openLibrary: vi.fn().mockResolvedValue([]), google: vi.fn().mockResolvedValue([]) };
    await expect(searchBooks(result.titolo, undefined, engines)).resolves.toMatchObject({ results: [] });
    expect(engines.google).toHaveBeenCalledOnce();
  });

  it("reports failure when every catalogue is unavailable", async () => {
    const error = new Error("Catalogo non disponibile");
    const engines = { apple: vi.fn().mockRejectedValue(error), openLibrary: vi.fn().mockRejectedValue(error), google: vi.fn().mockRejectedValue(error) };
    await expect(searchBooks(result.titolo, undefined, engines)).rejects.toBe(error);
  });

  it("stops on cancellation instead of calling another catalogue", async () => {
    const error = new DOMException("Interrotto", "AbortError");
    const engines = { apple: vi.fn().mockRejectedValue(error), openLibrary: vi.fn(), google: vi.fn() };
    await expect(searchBooks(result.titolo, undefined, engines)).rejects.toBe(error);
    expect(engines.openLibrary).not.toHaveBeenCalled();
    expect(engines.google).not.toHaveBeenCalled();
  });
});