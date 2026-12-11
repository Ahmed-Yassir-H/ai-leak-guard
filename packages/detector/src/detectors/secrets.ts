// Passwords, API keys, tokens, private keys and connection strings.
//
// Known key formats (a fixed prefix like "ghp_" or "AKIA") are matched
// directly and are almost never wrong. Generic secrets ("DB_PASSWORD=...")
// need more care: code is full of words like "password" and "token" next to
// things that are not secrets (types, variable names, env lookups), so the
// value is checked before it counts.
//
// Every quantifier has an upper bound, so a huge paste can't make a pattern
// backtrack for seconds.
import type { Finding } from "../types";
import { NOT_A_SECRET, entropy, isPlaceholderValue } from "../validators";
import { finding, firstGroup, groupSpan } from "./util";

const KEY_PATTERNS: Array<{ re: RegExp; detail: string; confidence: number }> = [
  { re: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g, detail: "AWS access key", confidence: 0.95 },
  { re: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g, detail: "Google API key", confidence: 0.95 },
  { re: /\bAQ\.[A-Za-z0-9_-]{30,200}/g, detail: "Google API key", confidence: 0.9 },
  { re: /\bgh[pousr]_[A-Za-z0-9]{36,255}\b/g, detail: "GitHub token", confidence: 0.99 },
  { re: /\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g, detail: "GitHub token", confidence: 0.99 },
  { re: /\bglpat-[A-Za-z0-9_-]{20,100}/g, detail: "GitLab token", confidence: 0.99 },
  { re: /\bxox[abposr]-[A-Za-z0-9-]{10,250}/g, detail: "Slack token", confidence: 0.97 },
  { re: /\bhttps:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]{20,200}/g, detail: "Slack webhook", confidence: 0.97 },
  { re: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,247}\b/g, detail: "Stripe live key", confidence: 0.99 },
  { re: /\b(?:sk|rk)_test_[A-Za-z0-9]{16,247}\b/g, detail: "Stripe test key", confidence: 0.6 },
  { re: /\bwhsec_[A-Za-z0-9+/=]{24,100}/g, detail: "Webhook signing secret", confidence: 0.95 },
  { re: /\bsk-ant-[A-Za-z0-9_-]{20,250}/g, detail: "Anthropic API key", confidence: 0.99 },
  { re: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,250}/g, detail: "OpenAI API key", confidence: 0.99 },
  { re: /\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}\b/g, detail: "OpenAI API key", confidence: 0.99 },
  { re: /\bsk-(?!ant-|proj-|svcacct-|admin-)[A-Za-z0-9]{32,64}\b/g, detail: "AI service API key", confidence: 0.85 },
  { re: /\bgsk_[A-Za-z0-9]{40,64}\b/g, detail: "Groq API key", confidence: 0.99 },
  { re: /\bxai-[A-Za-z0-9]{40,100}\b/g, detail: "xAI API key", confidence: 0.97 },
  { re: /\bhf_[A-Za-z0-9]{30,64}\b/g, detail: "Hugging Face token", confidence: 0.97 },
  { re: /\bnpm_[A-Za-z0-9]{36}\b/g, detail: "npm token", confidence: 0.97 },
  { re: /\bpypi-[A-Za-z0-9_-]{50,250}/g, detail: "PyPI token", confidence: 0.97 },
  { re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g, detail: "SendGrid API key", confidence: 0.99 },
  { re: /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/g, detail: "Shopify token", confidence: 0.99 },
  { re: /\bsbp_[a-f0-9]{40}\b/g, detail: "Supabase token", confidence: 0.97 },
  { re: /\bdop_v1_[a-f0-9]{64}\b/g, detail: "DigitalOcean token", confidence: 0.99 },
  { re: /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,40}\b/g, detail: "Resend API key", confidence: 0.9 },
  { re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, detail: "Telegram bot token", confidence: 0.95 },
  { re: /\bAccountKey=[A-Za-z0-9+/]{40,100}={0,2}/g, detail: "Azure storage key", confidence: 0.95 },
  { re: /\bSharedAccessKey=[A-Za-z0-9+/]{40,100}={0,2}/g, detail: "Azure access key", confidence: 0.95 },
];

const AWS_SECRET =
  /\b(?:aws_?secret_?access_?key|aws_?secret_?key|secret_?access_?key)["']?\s{0,3}[:=]\s{0,3}["']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+=])/gid;

export function detectApiKeys(text: string): Finding[] {
  const out: Finding[] = [];
  for (const { re, detail, confidence } of KEY_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const value = m[0];
      // AWS's documentation uses a sample access key ending in "EXAMPLE"; tutorials are full of keys like it.
      const fake = /EXAMPLE|XXXXXXXX|0{16}/i.test(value);
      out.push(finding("api_key", start, start + value.length, text, fake ? 0.3 : confidence, detail));
    }
  }
  for (const m of text.matchAll(AWS_SECRET)) {
    const span = groupSpan(m, 1);
    if (!span) continue;
    const fake = /EXAMPLE/i.test(m[1]!);
    out.push(finding("api_key", span[0], span[1], text, fake ? 0.3 : 0.95, "AWS secret key"));
  }
  return out;
}

const PRIVATE_KEY =
  /-----BEGIN ((?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?)-----[\s\S]*?(?:-----END \1-----|\n[ \t]*\n|$)/g;
const PUTTY_KEY = /PuTTY-User-Key-File-\d:[\s\S]{0,2000}?Private-Lines:\s*\d+\s*\n(?:[A-Za-z0-9+/=]{1,100}\r?\n?){1,100}/g;

export function detectPrivateKeys(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(PRIVATE_KEY)) {
    const start = m.index!;
    const end = start + m[0].trimEnd().length;
    out.push(finding("private_key", start, end, text, 0.99, `${m[1]!.replace(/ BLOCK$/, "").toLowerCase()}`));
  }
  for (const m of text.matchAll(PUTTY_KEY)) {
    const start = m.index!;
    out.push(finding("private_key", start, start + m[0].trimEnd().length, text, 0.99, "PuTTY private key"));
  }
  return out;
}

const JWT = /\beyJ[A-Za-z0-9_-]{8,2000}\.eyJ[A-Za-z0-9_-]{8,8000}\.[A-Za-z0-9_-]{8,2000}/g;

export function detectJwts(text: string): Finding[] {
  return [...text.matchAll(JWT)].map((m) =>
    finding("jwt", m.index!, m.index! + m[0].length, text, 0.9, "Signed login token (JWT)"),
  );
}

const CONNECTION =
  /\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver|ftps?|sftp|smtps?|ldaps?|https?):\/\/([^\s:@/'"<>]{1,100}):([^\s@/'"<>]{1,200})@[^\s'"<>`)]{1,300}/gi;
const FAKE_PASSWORDS = new Set(["password", "pass", "passwd", "pwd", "secret", "pw", "user", "username", "x"]);

export function detectConnectionStrings(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(CONNECTION)) {
    const password = m[3]!;
    const fake = isPlaceholderValue(password) || FAKE_PASSWORDS.has(password.toLowerCase());
    const web = /^https?$/i.test(m[1]!);
    const start = m.index!;
    const value = m[0].replace(/[.,;:]+$/, ""); // sentence punctuation after the address
    out.push(
      finding(
        "connection_string",
        start,
        start + value.length,
        text,
        fake ? 0.3 : web ? 0.85 : 0.95,
        web ? "Web address with a password" : "Database connection string",
      ),
    );
  }
  return out;
}

// "Password-like" keys only need a believable value; "token-like" keys need a random looking one,
// because code says token = nextToken() far more often than it holds a real token.
const PASSWORD_WORDS = "pass(?:word|wd|phrase|code)|pwd";
const SECRET_WORDS =
  "secret|api[_-]?key|apikey|access[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|signing[_-]?key|encryption[_-]?key|token";

const ASSIGNMENT = new RegExp(
  String.raw`(?<![\w-])([A-Za-z0-9_.-]{0,30}?(?:(${PASSWORD_WORDS})|${SECRET_WORDS})[A-Za-z0-9_-]{0,30})["']?\s{0,3}(?::=|=>|=|:)\s{0,3}` +
    String.raw`(?:"([^"\r\n]{1,200})"|'([^'\r\n]{1,200})'|\x60([^\x60\r\n]{1,200})\x60|([^\s"'\x60,;&)}\]]{1,200}))`,
  "gid",
);

// "my password is Summer2024!" and the Arabic "كلمة المرور هي ..."
// Formatting around the value (quotes, backticks, **bold**) is skipped, not counted as part of the password.
const SENTENCE = /(?:\b(?:password|passcode|passwd|pwd)\s+(?:is|was)|(?:كلمة\s+(?:المرور|السر)|الرقم\s+السري)\s*(?:هي|:)?)\s*:?\s+["'\x60*_]{0,2}([^\s"'\x60]{4,100})/giud;

const CLOSERS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/**
 * Drops sentence punctuation and formatting that follows a value written in
 * prose: "(my password is abc123)." gives abc123. A closing bracket is kept
 * when the value itself opened it, as in "pa(ss)".
 */
export function trimTrailing(value: string): string {
  let out = value.replace(/[.,;:*_>]+$/, "");
  while (/[)\]}]$/.test(out)) {
    const close = out.slice(-1);
    const open = CLOSERS[close]!;
    if (out.split(open).length > out.split(close).length - 1) break;
    out = out.slice(0, -1).replace(/[.,;:*_>]+$/, "");
  }
  return out;
}

const NOT_A_PASSWORD_WORD = new Set([
  "incorrect", "invalid", "wrong", "too", "required", "missing", "empty", "expired", "correct", "valid",
  "set", "not", "being", "the", "a", "an", "stored", "hashed", "encrypted", "saved", "changed", "reset",
  "needed", "case", "used", "sent", "shown", "visible", "weak", "strong", "long", "short", "same",
  "different", "also", "still", "now", "only", "never", "always", "updated", "protected", "optional",
]);

/** Is this believable as a real secret value, rather than code, a type, or a stand in? */
function plausibleSecret(raw: string, quoted: boolean, passwordKey: boolean): boolean {
  const v = raw.trim();
  if (isPlaceholderValue(v)) return false;
  if (NOT_A_SECRET.has(v.toLowerCase().replace(/[?!]$/, ""))) return false;
  if ((v.match(/\s/g)?.length ?? 0) >= 3) return false; // a sentence, e.g. an error message
  if (passwordKey) {
    if (v.length < (quoted ? 4 : 6)) return false;
  } else if (v.length < 12 || entropy(v) < 3) {
    return false;
  }
  if (!quoted) {
    if (/[()[\]{}<>]/.test(v)) return false; // a function call or generic type
    if (/^[A-Za-z_$][\w$]*$/.test(v) && !/\d/.test(v)) return false; // a variable name
    if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(v)) return false; // obj.prop
    if (/^(?:https?:)?\/\//.test(v)) return false;
    if (!passwordKey && /^-?\d+(?:\.\d+)?$/.test(v)) return false; // a number (timeouts, lengths)
  }
  return true;
}

export function detectPasswords(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(ASSIGNMENT)) {
    const key = m[1]!;
    if (/^(?:type|name|id|for|placeholder|autocomplete|label)$/i.test(key)) continue;
    const g = firstGroup(m, [3, 4, 5, 6]);
    if (g === null) continue;
    const passwordKey = m[2] !== undefined;
    const quoted = g !== 6;
    let span = groupSpan(m, g);
    if (!span) continue;
    let value = m[g]!;
    if (!quoted) {
      const trimmed = value.replace(/[.,:]+$/, "");
      span = [span[0], span[0] + trimmed.length];
      value = trimmed;
    }
    if (!plausibleSecret(value, quoted, passwordKey)) continue;
    const confidence = passwordKey ? (quoted ? 0.85 : 0.75) : 0.85;
    out.push(finding("password", span[0], span[1], text, confidence, passwordKey ? "Password" : "Secret value"));
  }
  for (const m of text.matchAll(SENTENCE)) {
    const span = groupSpan(m, 1);
    if (!span) continue;
    const value = trimTrailing(m[1]!);
    if (NOT_A_PASSWORD_WORD.has(value.toLowerCase()) || isPlaceholderValue(value)) continue;
    if (NOT_A_SECRET.has(value.toLowerCase())) continue;
    out.push(finding("password", span[0], span[0] + value.length, text, 0.8, "Password"));
  }
  return out;
}

export function detectSecrets(text: string): Finding[] {
  return [
    ...detectPrivateKeys(text),
    ...detectApiKeys(text),
    ...detectJwts(text),
    ...detectConnectionStrings(text),
    ...detectPasswords(text),
  ];
}
