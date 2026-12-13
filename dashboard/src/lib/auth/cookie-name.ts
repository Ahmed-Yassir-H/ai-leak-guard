// Kept in its own tiny file so src/proxy.ts can import it without pulling in
// database or server-only code.
// In production the __Host- prefix makes the browser refuse the cookie unless it
// is Secure, for this exact host and path /, so no other site (not even a
// subdomain) can plant or overwrite it. Plain http://localhost uses the plain name.
export const ADMIN_COOKIE = process.env.NODE_ENV === "production" ? "__Host-alg_admin" : "alg_admin";
