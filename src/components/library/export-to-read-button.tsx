import { Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { toReadToCsv, type Book } from "@/lib/books";

export function ExportToReadButton({ books, isLoading, menuItem = false }: { books: Book[]; isLoading: boolean; menuItem?: boolean }) {
  function exportList() {
    const count = books.filter((book) => !book.letto).length;
    if (count === 0) {
      toast("Nessun libro da leggere da esportare");
      return;
    }
    const blob = new Blob(["\uFEFF" + toReadToCsv(books)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `libri-da-leggere-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    toast.success(`Esportati ${count} libri da leggere`);
  }

  if (menuItem) return (
    <DropdownMenuItem onSelect={exportList} disabled={isLoading} className="min-h-11">
      <Download /> Esporta lista da leggere
    </DropdownMenuItem>
  );

  return (
    <Button
      variant="outline"
      onClick={exportList}
      disabled={isLoading}
      title="Scarica tutti i libri da leggere, con titolo e autore, anche se hai applicato filtri"
      className="w-full min-[480px]:w-auto"
    >
      <Download /> Esporta lista da leggere
    </Button>
  );
}