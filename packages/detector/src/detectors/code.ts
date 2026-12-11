// Source code detection.
//
// There is no single pattern for "code", so each line gets a score from
// strong signals (keywords at line start, lines ending in ; or {, arrows,
// SQL) and the paste counts as code when enough lines score. Data (JSON) and
// stack traces are deliberately neutral: they are not the company's code.
//
// Code from Stack Overflow looks exactly like company code. If the policy
// lists code markers (internal package names, copyright lines), only code
// containing one of them counts, which removes most false alarms.
import type { Finding } from "../types";
import { finding } from "./util";

const STRONG = [
  /^\s*(?:import|export|from\s+\S+\s+import|package|using|namespace|#include|#define|require\s*\(|module\.exports)\b/,
  /^\s*(?:async\s+)?(?:def|class|function|fn|func|interface|struct|enum|trait|impl|public|private|protected|internal|static|override|abstract)\s+[\w<]/,
  /^\s*(?:const|let|var|val|auto)\s+[\w{[$]+\s*[:=]/,
  /^\s*(?:return|throw|yield|await)\b.*[;)\]}]?\s*$/,
  /^\s*(?:if|for|foreach|while|switch|catch|elif|else\s+if)\s*\(.*\)\s*\{?\s*$/,
  /^\s*(?:if|for|while|elif|else|try|except|finally|with)\b.*:\s*$/,
  /^\s*(?:try|else|finally|do)\s*\{\s*$/,
  /\b(?:SELECT|UPDATE|DELETE\s+FROM|INSERT\s+INTO|CREATE\s+(?:TABLE|INDEX|VIEW|FUNCTION)|ALTER\s+TABLE|JOIN|WHERE|GROUP\s+BY)\b/,
  /[;{]\s*(?:\/\/.*)?$/,
  /=>|->\s*\w|::\w|:=|!==|===|\+\+;|&&|\|\|/,
  /^\s*@\w+(?:\(.*\))?\s*$/, // decorators / annotations
  /^\s*<\/?[a-zA-Z][\w-]*(?:\s+[\w:-]+(?:=(?:"[^"]*"|'[^']*'|\{[^}]*\}))?)*\s*\/?>\s*$/, // markup
  /\b\w{1,60}\([^()]{0,200}\)\s*;\s*$/,
];

/** Lines that look structured but are data or logs, not code. */
const NEUTRAL = [
  /^\s*[{}[\]()]+[,;]?\s*$/, // brackets alone (JSON and code both have them)
  /^\s*"[^"]*"\s*:\s*.*,?\s*$/, // JSON "key": value
  /^\s*at\s+[\w.$<>]+\s*\(.*\)\s*$/, // stack trace line
  /^\s*(?:\d{4}-\d{2}-\d{2}|\[\d{2}:\d{2})/, // log line starting with a date or time
];

/** Lines longer than this are never scored: minified files and data blobs, and it keeps scoring fast. */
const MAX_LINE = 400;

function isCodeLine(line: string): boolean | null {
  if (line.length > MAX_LINE) return null;
  if (NEUTRAL.some((re) => re.test(line))) return null;
  return STRONG.some((re) => re.test(line));
}

export function detectSourceCode(text: string, minLines = 8, markers: string[] = []): Finding[] {
  const lines = text.split(/\r?\n/);
  let counted = 0;
  let code = 0;
  let first = -1;
  let last = -1;
  let offset = 0;
  let firstOffset = 0;
  let lastEnd = 0;
  for (const line of lines) {
    const lineEnd = offset + line.length;
    if (line.trim()) {
      const verdict = isCodeLine(line);
      if (verdict !== null) {
        counted++;
        if (verdict) {
          code++;
          if (first < 0) {
            first = counted;
            firstOffset = offset + (line.length - line.trimStart().length);
          }
          last = counted;
          lastEnd = lineEnd;
        }
      }
    }
    offset = lineEnd + (text[lineEnd] === "\r" ? 2 : 1);
  }
  const nonEmpty = lines.filter((l) => l.trim()).length;
  if (nonEmpty < minLines || code < 3 || counted === 0) return [];
  const ratio = code / counted;
  if (ratio < 0.45) return [];

  const usable = markers.map((m) => m.trim()).filter(Boolean);
  const lower = text.toLowerCase();
  const marked = usable.find((m) => lower.includes(m.toLowerCase()));
  let confidence = Math.min(0.95, 0.35 + ratio * 0.6);
  let detail = `${nonEmpty} lines of source code`;
  if (usable.length) {
    confidence = marked ? 0.95 : 0.3;
    if (marked) detail = `${nonEmpty} lines of company code (matched "${marked}")`;
  }
  return [finding("source_code", firstOffset, lastEnd, text, confidence, detail)];
}
