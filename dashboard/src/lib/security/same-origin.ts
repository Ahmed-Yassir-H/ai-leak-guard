import "server-only";

/**
 * Blocks cross-site request forgery: another website can make a visitor's
 * browser send a request here, but the browser labels it with that site's
 * Origin, which won't match our host. Requests with no Origin (curl, server
 * to server) carry no visitor cookies from a browser, so they're allowed.
 */
export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
