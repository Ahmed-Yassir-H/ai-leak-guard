// Per-request Content Security Policy, from the "Per-request CSP nonce" Dev
// Pattern. No Node-only imports: the proxy runs on Web APIs.
const isDev = process.env.NODE_ENV !== "production";

export function buildCsp(nonce?: string) {
  const scripts = nonce ? `'nonce-${nonce}' 'strict-dynamic' 'self' 'unsafe-inline'` : `'self' 'unsafe-inline'`;
  return [
    "default-src 'self'",
    `script-src ${scripts}${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "font-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function newNonce() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
