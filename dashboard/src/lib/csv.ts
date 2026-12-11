// CSV building, from the "CSV encoding" Dev Pattern: a UTF-8 byte order mark
// so Excel shows non-Latin text correctly, and a guard against formula
// injection (a cell starting with = + - @ would run as a formula in Excel).
export type Cell = string | number | boolean | null | undefined;

export function csvEscape(value: Cell) {
  let text = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value ?? "");
  if (/^[=+@\t\r-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCsv(rows: Cell[][]) {
  return String.fromCharCode(0xfeff) + rows.map((r) => r.map(csvEscape).join(",")).join("\r\n");
}
