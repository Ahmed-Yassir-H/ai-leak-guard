import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { alignEntities, chunkText, cleanSpans, fold, mayNeedModel, spansToFindings } from "../src/shared/ner";

const values = (text: string, spans: Array<{ start: number; end: number }>) => spans.map((s) => text.slice(s.start, s.end));

describe("mapping model output back onto the text", () => {
  it("folds case and accents but remembers original positions", () => {
    const { folded, map } = fold("José ÉCOLE");
    expect(folded).toBe("jose ecole");
    expect(map.slice(0, 5)).toEqual([0, 1, 2, 3, 4]);
  });

  it("finds each lowercase, accent free name in the original text, in order", () => {
    const text = "Reply to José Cooper, then to jane DOE. José Cooper again.";
    const spans = alignEntities(text, [
      { entity_group: "PERSON", word: "jose cooper", score: 0.99 },
      { entity_group: "PERSON", word: "jane doe", score: 0.9 },
      { entity_group: "ORGANIZATION", word: "doe", score: 0.5 },
      { entity_group: "PERSON", word: "jose cooper", score: 0.98 },
    ]);
    expect(values(text, spans)).toEqual(["José Cooper", "jane DOE", "José Cooper"]);
    expect(spans[2]!.start).toBe(text.lastIndexOf("José"));
  });

  it("tidies spans: titles off, hyphenated names joined, tiny pieces dropped", () => {
    const text = "The patient, Mr. O'Neil, and Priyanka Chopra-Jonas, and X.";
    const raw = alignEntities(text, [
      { entity_group: "PERSON", word: "mr. o'neil", score: 0.86 },
      { entity_group: "PERSON", word: "priyanka chopra", score: 0.99 },
      { entity_group: "PERSON", word: "jonas", score: 0.84 },
      { entity_group: "PERSON", word: "x", score: 0.6 },
    ]);
    expect(values(text, cleanSpans(text, raw))).toEqual(["O'Neil", "Priyanka Chopra-Jonas"]);
  });

  it("splits long text into chunks that cover it exactly", () => {
    const text = Array.from({ length: 300 }, (_, i) => `Sentence ${i} mentions nobody in particular.`).join(" ");
    const chunks = chunkText(text, 1000);
    expect(chunks.map((c) => c.text).join("")).toBe(text);
    expect(chunks.every((c) => c.text.length <= 1000)).toBe(true);
    expect(chunks.every((c, i) => i === 0 || c.offset === chunks[i - 1]!.offset + chunks[i - 1]!.text.length)).toBe(true);
  });

  it("turns spans into findings", () => {
    const [f] = spansToFindings("Ask Omar", [{ start: 4, end: 8, score: 0.98 }]);
    expect(f).toMatchObject({ detector: "person_name", value: "Omar", label: "NAME", confidence: 0.93 });
  });

  it("only asks the model when a name is plausible", () => {
    expect(mayNeedModel("ask omar about the invoice")).toBe(false);
    expect(mayNeedModel("The build is green.")).toBe(false);
    expect(mayNeedModel("please ask Omar about it")).toBe(true);
    expect(mayNeedModel("Omar called.")).toBe(true);
  });
});

// Runs the real model when it has been downloaded (node extension/scripts/fetch-model.mjs).
const modelDir = fileURLToPath(new URL("../models/", import.meta.url));
const haveModel = existsSync(`${modelDir}bert-small-pii/onnx/model_quantized.onnx`);

describe.skipIf(!haveModel)("the real model, end to end", () => {
  it("finds names the rules miss and places them exactly", async () => {
    const { env, pipeline } = await import("@huggingface/transformers");
    env.allowRemoteModels = false;
    env.localModelPath = modelDir;
    const ner = await pipeline("token-classification", "bert-small-pii", { dtype: "q8" });
    const text = "Ask Omar about the invoice and cc Siti Aminah. Will this work on Monday?";
    const out = (await ner(text, { aggregation_strategy: "simple" })) as Array<{ entity_group: string; score: number; word: string }>;
    const spans = cleanSpans(text, alignEntities(text, out));
    expect(values(text, spans)).toEqual(["Omar", "Siti Aminah"]);

    // Addresses: kept with their house number and postcode; a city alone is dropped.
    const place = "Deliver to 45 Lorong Hang Jebat, Melaka 75200 by Friday. We also have an office in London.";
    const raw = (await ner(place, { aggregation_strategy: "simple" })) as Array<{ entity_group: string; score: number; word: string }>;
    const found = spansToFindings(place, cleanSpans(place, alignEntities(place, raw)));
    expect(found.map((f) => [f.label, f.value])).toEqual([["ADDRESS", "45 Lorong Hang Jebat, Melaka 75200"]]);
  }, 60_000);
});

describe("places from the model", () => {
  const place = (text: string, part: string, score = 0.9) => {
    const start = text.indexOf(part);
    return { start, end: start + part.length, score, kind: "place" as const };
  };

  it("joins the parts of an address and takes the house number before it", () => {
    const text = "Customer address: No. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur.";
    const spans = cleanSpans(text, [place(text, "Jalan Bukit Bintang"), place(text, "55100 Kuala Lumpur")]);
    expect(spansToFindings(text, spans).map((f) => f.value)).toEqual(["No. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur"]);
  });

  it("takes the house number and street words the model left out", () => {
    const text = "She moved to 88 Ocean Breeze Vista, Penang 10450 last year.";
    const spans = cleanSpans(text, [place(text, "Breeze Vista, Penang 10450")]);
    expect(spansToFindings(text, spans).map((f) => f.value)).toEqual(["88 Ocean Breeze Vista, Penang 10450"]);
  });

  it("drops places without a number (cities, countries, a street name alone)", () => {
    const text = "We met in London, then walked down Baker Street.";
    const spans = cleanSpans(text, [place(text, "London"), place(text, "Baker Street")]);
    expect(spansToFindings(text, spans)).toEqual([]);
  });

  it("keeps names and places apart", () => {
    const text = "Jane Cooper, 221B Baker Street";
    const name = { start: 0, end: 11, score: 0.99 };
    const spans = cleanSpans(text, [name, place(text, "221B Baker Street")]);
    expect(spansToFindings(text, spans).map((f) => [f.label, f.value])).toEqual([
      ["NAME", "Jane Cooper"],
      ["ADDRESS", "221B Baker Street"],
    ]);
  });
});
