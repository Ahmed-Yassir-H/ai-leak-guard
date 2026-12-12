// Reading the text of a PDF with PDF.js, in the offscreen page (PDF.js is too
// large to load on every AI site). The library is passed in so the same code
// runs on the browser build here and on the Node build in the tests.
import type * as PdfJs from "pdfjs-dist";

/** Stop after this many pages or characters; the rules scan at most a million characters anyway. */
const MAX_PAGES = 500;
const MAX_CHARS = 1_000_000;

// "reason", not "error": the extension's messaging treats an answer with an error field as a failed call.
export type PdfResult = { ok: true; text: string; pages: number } | { ok: false; reason: "password" | "damaged" };

interface TextItemLike {
  str?: string;
  hasEOL?: boolean;
}

export async function readPdf(lib: Pick<typeof PdfJs, "getDocument">, data: Uint8Array): Promise<PdfResult> {
  const task = lib.getDocument({
    data,
    useWasm: false, // the WebAssembly image decoders aren't needed to read text
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0, // errors only: missing font files matter for drawing pages, not for reading text
  });
  let doc: PdfJs.PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (err) {
    const name = (err as { name?: string })?.name;
    void task.destroy();
    return { ok: false, reason: name === "PasswordException" ? "password" : "damaged" };
  }
  try {
    // PDF.js can "open" a broken file as a document without pages; that is damage, not an empty PDF.
    if (doc.numPages < 1) return { ok: false, reason: "damaged" };
    const pages: string[] = [];
    let total = 0;
    const count = Math.min(doc.numPages, MAX_PAGES);
    for (let n = 1; n <= count && total < MAX_CHARS; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items as TextItemLike[]) {
        if (typeof item.str !== "string") continue;
        text += item.str;
        if (item.hasEOL) text += "\n";
      }
      page.cleanup();
      pages.push(text.trim());
      total += text.length;
    }
    return { ok: true, text: pages.filter(Boolean).join("\n\n"), pages: doc.numPages };
  } catch {
    return { ok: false, reason: "damaged" }; // opened, but a page couldn't be read
  } finally {
    await task.destroy();
  }
}
