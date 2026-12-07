import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCoverRecognition, pickVisionModels, recognizeBookCover } from "@/lib/groq";

describe("Da foto copertina", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("prefers current Groq vision models without selecting text-only Qwen or safety models", () => {
    expect(pickVisionModels([
      "qwen/qwen3-32b", "meta-llama/llama-4-scout-17b",
      "meta-models/muse-spark-open", "qwen/qwen3.8-27b", "llama-guard-vision",
    ])).toEqual([
      "qwen/qwen3.8-27b", "meta-models/muse-spark-open", "meta-llama/llama-4-scout-17b",
    ]);
  });

  it("recognizes a cover when the account lists Qwen but no legacy vision models", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [
        { id: "qwen/qwen3-32b", active: true },
        { id: "qwen/qwen3.8-27b", active: true },
      ] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: {
        content: '{"titolo":"Il nome della rosa","autore":"Umberto Eco","isbn":""}',
      } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const image = "data:image/jpeg;base64,copertina";
    await expect(recognizeBookCover(image, "test-key")).resolves.toEqual({
      titolo: "Il nome della rosa", autore: "Umberto Eco", isbn: "",
    });
    const request = fetchMock.mock.calls[1]?.[1] as RequestInit | undefined;
    const body = JSON.parse(String(request?.body)) as { model: string; messages: { content: { image_url?: { url: string } }[] }[] };
    expect(body.model).toBe("qwen/qwen3.8-27b");
    expect(body.messages[0]?.content[1]?.image_url?.url).toBe(image);
  });

  it("falls back to another multimodal model when Qwen is inaccessible", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [
        { id: "qwen/qwen3.8-27b" }, { id: "meta-models/muse-spark-open" },
      ] }))
      .mockResolvedValueOnce(new Response("Forbidden", { status: 403 }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{"titolo":"Dune"}' } }] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(recognizeBookCover("data:image/jpeg;base64,test", "test-key")).resolves.toEqual({
      titolo: "Dune", autore: "", isbn: "",
    });
    const request = fetchMock.mock.calls[2]?.[1] as RequestInit | undefined;
    expect(JSON.parse(String(request?.body))).toMatchObject({ model: "meta-models/muse-spark-open" });
  });

  it("does not call chat when the only multimodal model is inactive", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ data: [
      { id: "qwen/qwen3.8-27b", active: false }, { id: "qwen/qwen3-32b" },
    ] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(recognizeBookCover("data:image/jpeg;base64,test", "test-key")).rejects.toThrow("Model Permissions");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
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
