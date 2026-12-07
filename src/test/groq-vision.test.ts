import { describe, expect, it } from "vitest";
import { parseCoverRecognition, pickVisionModels } from "@/lib/groq";

describe("Da foto copertina", () => {
  it("picks only vision / llama-4 models, vision first", () => {
    expect(
      pickVisionModels(["llama-3.3-70b-versatile", "meta-llama/llama-4-scout-17b", "llama-3.2-11b-vision-preview"]),
    ).toEqual(["llama-3.2-11b-vision-preview", "meta-llama/llama-4-scout-17b"]);
  });

  it("reads titolo, autore and isbn from a fenced JSON answer", () => {
    expect(parseCoverRecognition('```json\n{"titolo":" Il nome della rosa ","autore":"Umberto Eco","isbn":"978-88-452"}\n```')).toEqual({
      titolo: "Il nome della rosa",
      autore: "Umberto Eco",
      isbn: "97888452",
    });
  });
});
