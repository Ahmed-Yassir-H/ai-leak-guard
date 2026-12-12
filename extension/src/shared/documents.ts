// Reading the text inside documents before they are uploaded.
//
// Word, Excel and PowerPoint files (.docx, .xlsx, .pptx) are zip archives of
// XML. They are unpacked here with the browser's own DecompressionStream, so no
// library is needed and this runs in the content script. PDFs need PDF.js,
// which is large, so they are read in the offscreen page instead (pdf.ts).
//
// The kind of file is decided from its first bytes, not its name or the type
// the browser reports: a renamed file is still read for what it is.

export type DocumentKind = "pdf" | "docx" | "xlsx" | "pptx";

/** Office and PDF files larger than this are not read; the employee is asked instead. */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
/** Unpacked XML larger than this is not read (a "zip bomb" would otherwise fill memory). */
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;

const startsWith = (bytes: Uint8Array, ascii: string) => [...ascii].every((c, i) => bytes[i] === c.charCodeAt(0));

/** What kind of document these bytes are, from their content, or null for anything else. */
export function sniffDocument(bytes: Uint8Array): DocumentKind | null {
  if (startsWith(bytes, "%PDF-")) return "pdf";
  if (!startsWith(bytes, "PK\x03\x04")) return null;
  const names = listZip(bytes)?.map((e) => e.name) ?? [];
  if (names.includes("word/document.xml")) return "docx";
  if (names.includes("xl/workbook.xml")) return "xlsx";
  if (names.includes("ppt/presentation.xml")) return "pptx";
  return null;
}

// ---- zip ----

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number; // of the local file header
}

/** The entries of a zip archive, from its central directory, or null if it isn't one. */
function listZip(bytes: Uint8Array): ZipEntry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end of central directory record is in the last 64 KB (after an optional comment).
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  for (let n = 0; n < count && n < 10_000; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    entries.push({
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      offset: view.getUint32(p + 42, true),
      name: decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength)),
    });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function readEntry(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const h = entry.offset;
  if (view.getUint32(h, true) !== 0x04034b50) throw new Error("damaged zip");
  const start = h + 30 + view.getUint16(h + 26, true) + view.getUint16(h + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8) throw new Error("unsupported zip compression");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_UNPACKED_BYTES) {
      await reader.cancel();
      throw new Error("document too large when unpacked");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

// ---- XML ----

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    }
    return ENTITIES[e] ?? m;
  });
}

/**
 * Text of Word or PowerPoint XML: the text runs (w:t / a:t), with paragraph
 * ends, line breaks and tabs kept so the result reads like the document.
 */
function runsToText(xml: string, ns: "w" | "a"): string {
  const token = new RegExp(String.raw`<${ns}:t(?:\s[^>]*)?>([^<]*)</${ns}:t>|<${ns}:(?:tab)\s*/>|<${ns}:(?:br|cr)\b[^>]*/>|</${ns}:p>`, "g");
  let out = "";
  for (const m of xml.matchAll(token)) {
    if (m[1] !== undefined) out += decodeXml(m[1]);
    else if (m[0].includes(":tab")) out += "\t";
    else out += "\n";
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

/** "A1" gives 0, "C7" gives 2. */
function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.match(/^[A-Z]+/)?.[0] ?? "A") n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/**
 * Each sheet as CSV text, so the same rules apply as for a CSV upload (a
 * "Name" column, card numbers stored as numbers, and so on).
 */
function sheetToCsv(xml: string, shared: string[]): string {
  const lines: string[] = [];
  for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const c of row[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]!;
      const body = c[2] ?? "";
      const ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1];
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      let value = "";
      if (type === "inlineStr") value = [...body.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decodeXml(t[1]!)).join("");
      else {
        const v = body.match(/<v>([^<]*)<\/v>/)?.[1];
        if (v !== undefined) value = type === "s" ? (shared[Number(v)] ?? "") : decodeXml(v);
      }
      const at = ref ? columnIndex(ref) : cells.length;
      while (cells.length < at && cells.length < 16_384) cells.push("");
      cells[at] = csvCell(value);
    }
    if (cells.some(Boolean)) lines.push(cells.join(","));
  }
  return lines.join("\n");
}

const byNumber = (a: string, b: string) => Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0);

/** The text of a .docx, .xlsx or .pptx file. */
export async function officeText(bytes: Uint8Array, kind: Exclude<DocumentKind, "pdf">): Promise<string> {
  const entries = listZip(bytes);
  if (!entries) throw new Error("not a zip archive");
  const find = (re: RegExp) => entries.filter((e) => re.test(e.name)).sort((a, b) => byNumber(a.name, b.name));
  const read = (e: ZipEntry) => readEntry(bytes, e);

  if (kind === "docx") {
    // The body first, then headers, footers, footnotes, endnotes and comments.
    const parts = [
      ...find(/^word\/document\.xml$/),
      ...find(/^word\/(?:header|footer)\d*\.xml$/),
      ...find(/^word\/(?:footnotes|endnotes|comments)\.xml$/),
    ];
    return (await Promise.all(parts.map(async (e) => runsToText(await read(e), "w")))).filter(Boolean).join("\n\n");
  }
  if (kind === "pptx") {
    const parts = [...find(/^ppt\/slides\/slide\d+\.xml$/), ...find(/^ppt\/notesSlides\/notesSlide\d+\.xml$/)];
    return (await Promise.all(parts.map(async (e) => runsToText(await read(e), "a")))).filter(Boolean).join("\n\n");
  }
  const sharedEntry = find(/^xl\/sharedStrings\.xml$/)[0];
  const shared = sharedEntry
    ? [...(await read(sharedEntry)).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((si) =>
        [...si[1]!.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decodeXml(t[1]!)).join(""),
      )
    : [];
  const sheets = find(/^xl\/worksheets\/sheet\d+\.xml$/);
  return (await Promise.all(sheets.map(async (e) => sheetToCsv(await read(e), shared)))).filter(Boolean).join("\n\n");
}
