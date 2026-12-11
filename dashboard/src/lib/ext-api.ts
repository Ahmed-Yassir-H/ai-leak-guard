// Shared bits for the two endpoints the browser extension calls.
//
// They authenticate with the enrollment key in the Authorization header, never
// with cookies, so allowing any origin (CORS "*") is safe: a web page can't
// use a visitor's session to call them, because there is no session.
import "server-only";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Install-Id",
  "Access-Control-Max-Age": "86400",
};

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...CORS, "Cache-Control": "no-store", ...extra } });
}

export const preflight = () => new Response(null, { status: 204, headers: CORS });
