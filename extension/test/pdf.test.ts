import { describe, expect, it } from "vitest";
import { readPdf } from "../src/offscreen/pdf";
// @ts-expect-error plain JavaScript test helper without types
import { makePdf } from "../dev/samples/writers.mjs";

// The Node build of PDF.js; the extension uses the browser build in its offscreen page.
const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");

describe("reading PDFs", () => {
  it("returns the text, one line per line", async () => {
    const pdf = makePdf(["Invoice 88213", "Customer: Jane Cooper", "Ship to 221B Baker Street, London NW1 6XE"]);
    const res = await readPdf(lib, pdf);
    expect(res).toEqual({ ok: true, pages: 1, text: "Invoice 88213\nCustomer: Jane Cooper\nShip to 221B Baker Street, London NW1 6XE" });
  });

  it("reports a damaged file instead of returning nothing", async () => {
    const res = await readPdf(lib, new TextEncoder().encode("%PDF-1.4\nthis is not really a pdf"));
    expect(res).toEqual({ ok: false, reason: "damaged" });
  });
});
