import { Camera, Loader2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { BookFormValues } from "@/components/library/book-form-dialog";
import { lookupMissingData } from "@/lib/book-enrich";
import { getGroqKey, recognizeBookCover } from "@/lib/groq";
import { compressImage } from "@/lib/image-compress";

interface Props {
  onRecognized: (values: Partial<BookFormValues>) => void;
  className?: string;
  renderTrigger?: (choosePhoto: () => void, step: string | null) => ReactNode;
}

/** "Da foto": camera capture → Groq Vision → iTunes/Open Library details → prefilled form. */
export function PhotoAddButton({ onRecognized, className, renderTrigger }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<string | null>(null);

  async function handle(file: File) {
    const key = getGroqKey();
    if (!key) {
      toast.error("Configura la Groq API Key in Consigli AI per usare il riconoscimento da foto");
      return;
    }
    try {
      setStep("Preparo la foto...");
      const image = await compressImage(file);
      setStep("Riconosco la copertina...");
      const found = await recognizeBookCover(image, key);
      if (!found.titolo) throw new Error("Non sono riuscito a leggere il titolo. Riprova con una foto più nitida.");
      setStep("Cerco copertina e dettagli...");
      let extra = {};
      try {
        extra = await lookupMissingData({ titolo: found.titolo, autore: found.autore || null });
      } catch {
        toast.warning("Dettagli online non disponibili: compilati solo titolo e autore");
      }
      onRecognized({
        stato: "DA COMPRARE",
        ...extra,
        titolo: found.titolo,
        autore: found.autore || null,
      });
      toast.success(`Riconosciuto: "${found.titolo}"`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Riconoscimento non riuscito");
    } finally {
      setStep(null);
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handle(f);
        }}
      />
      {renderTrigger ? renderTrigger(() => input.current?.click(), step) : <Button type="button" variant="outline" disabled={Boolean(step)} onClick={() => input.current?.click()} className={className}>
        {step ? <Loader2 className="animate-spin" /> : <Camera />}
        {step ?? "Da foto"}
      </Button>}
    </>
  );
}
