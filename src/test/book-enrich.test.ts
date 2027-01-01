import { describe, expect, it, vi } from "vitest";
import { lookupMissingData } from "@/lib/book-enrich";

const book = { titolo: "Il nome della rosa", autore: "Umberto Eco", descrizione: "Testo mio", copertina_url: "https://example.test/cover.jpg", pagine: null };
const details = { ...book, pagine: 512 };
const googleBook = { ...details, id: "g1" };

describe("Missing page counts", () => {
  it("fills pages from OL without overwriting existing fields", async () => {
    const google = vi.fn();
    const engines = { apple: vi.fn(), openLibrary: vi.fn().mockResolvedValue([details]), google };
    await expect(lookupMissingData(book, undefined, engines)).resolves.toEqual({ pagine: 512 });
    expect(google).not.toHaveBeenCalled();
    expect(engines.apple).not.toHaveBeenCalled();
  });

  it("retries OL without author when the filtered edition has no pages", async () => {
    const openLibrary = vi.fn().mockResolvedValueOnce([book]).mockResolvedValueOnce([details]);
    await expect(lookupMissingData(book, undefined, { apple: vi.fn(), openLibrary })).resolves.toEqual({ pagine: 512 });
    expect(openLibrary).toHaveBeenNthCalledWith(2, book.titolo, null, undefined);
  });

  it("uses Google pages when OL finds the book without a page count", async () => {
    const google = vi.fn().mockResolvedValue([googleBook]);
    await expect(lookupMissingData(book, undefined, { apple: vi.fn(), openLibrary: vi.fn().mockResolvedValue([book]), google })).resolves.toEqual({ pagine: 512 });
    expect(google).toHaveBeenCalledWith(book.titolo, undefined);
  });

  it("prefers a matching OL edition with pages over one without pages", async () => {
    await expect(lookupMissingData(book, undefined, { apple: vi.fn(), openLibrary: vi.fn().mockResolvedValue([book, details]) })).resolves.toEqual({ pagine: 512 });
  });

  it("does not copy pages from an unrelated book", async () => {
    const unrelated = { ...details, titolo: "Un altro romanzo" };
    await expect(lookupMissingData(book, undefined, { apple: vi.fn(), openLibrary: vi.fn().mockResolvedValue([unrelated]), google: vi.fn().mockResolvedValue([{ ...unrelated, id: "g2" }]) })).resolves.toEqual({});
  });

  it("never overwrites a page count already entered", async () => {
    const engines = { apple: vi.fn(), openLibrary: vi.fn(), google: vi.fn() };
    await expect(lookupMissingData({ ...book, pagine: 300 }, undefined, engines)).resolves.toEqual({});
    expect(engines.openLibrary).not.toHaveBeenCalled();
    expect(engines.google).not.toHaveBeenCalled();
  });
});
