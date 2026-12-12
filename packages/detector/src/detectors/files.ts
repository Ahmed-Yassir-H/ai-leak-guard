// File uploads: some files are secrets by their name alone, and text files are
// read and scanned as they are. (PDF, Word, Excel and PowerPoint files are read
// by the extension, which hands their text to the same scan.)
import type { Finding } from "../types";
import { finding } from "./util";

const SECRET_FILE_NAMES: Array<[RegExp, string]> = [
  [/^\.env(?:\..+)?$/i, "Environment file with secrets"],
  [/^(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)(?:\.pub)?$/i, "SSH key"],
  [/\.(?:pem|key|p12|pfx|jks|keystore|ppk|asc|gpg|kdbx)$/i, "Key or certificate file"],
  [/^(?:credentials|\.npmrc|\.pypirc|\.pgpass|\.netrc|\.htpasswd|kubeconfig|\.dockercfg|secrets?\.(?:json|ya?ml|toml))$/i, "Credentials file"],
  [/^(?:wp-config\.php|settings\.py|appsettings\.json|application\.properties)$/i, "App config that often holds passwords"],
];

/** A finding for a file whose name alone marks it as secret, or null. */
export function checkFileName(name: string): Finding | null {
  const base = name.split(/[\\/]/).pop() ?? name;
  if (/\.pub$/i.test(base)) return null; // public keys are meant to be shared
  for (const [re, detail] of SECRET_FILE_NAMES) {
    if (re.test(base)) {
      const f = finding("secret_file", 0, base.length, base, 0.95, `${detail}: ${base}`);
      // the "config that often holds passwords" group is a hint, not a certainty
      return detail.startsWith("App config") ? { ...f, confidence: 0.6 } : f;
    }
  }
  return null;
}

const TEXT_EXTENSIONS =
  /\.(?:txt|md|markdown|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|config|env|log|xml|html?|css|scss|sql|sh|bash|zsh|ps1|bat|py|ipynb|js|mjs|cjs|jsx|ts|tsx|java|kt|kts|scala|go|rs|rb|php|cs|vb|c|cc|cpp|h|hpp|m|mm|swift|dart|r|pl|lua|tf|tfvars|hcl|gradle|properties|vue|svelte|graphql|proto)$/i;

/** Can this upload be read as text and scanned? */
export function isScannableTextFile(name: string, mimeType = ""): boolean {
  if (mimeType.startsWith("text/")) return true;
  if (/^application\/(?:json|xml|x-yaml|yaml|javascript|x-sh|sql|x-httpd-php)/.test(mimeType)) return true;
  const base = name.split(/[\\/]/).pop() ?? name;
  return TEXT_EXTENSIONS.test(base) || /^\.env/i.test(base) || /^(?:dockerfile|makefile|procfile)$/i.test(base);
}

/** Files larger than this are not read (scanning a 50 MB log would freeze the tab). */
export const MAX_SCAN_BYTES = 2 * 1024 * 1024;
