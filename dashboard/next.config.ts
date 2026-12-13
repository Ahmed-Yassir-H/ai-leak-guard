import path from "node:path";
import type { NextConfig } from "next";

// Basic security headers on every response. Pages also get a per-request CSP
// with a nonce from src/proxy.ts; API responses are JSON or CSV and never run
// scripts, so they get the strictest possible policy here.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // HTTPS only from now on (Vercel adds this itself; this covers a copy hosted elsewhere).
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keep the dev badge away from the sidebar's Sign out button.
  devIndicators: { position: "bottom-right" },
  // PGlite (Postgres compiled to WebAssembly) loads its own files at runtime; don't bundle it.
  serverExternalPackages: ["@electric-sql/pglite"],
  // The build type checks the app only. Tests need vitest, which is installed at the
  // repository root and not on Vercel (it installs the dashboard alone); the full
  // `npm run typecheck -w dashboard` in CI still checks the tests.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  // The detector is shared TypeScript source from packages/detector.
  transpilePackages: ["@aileakguard/detector"],
  turbopack: {
    // npm workspaces put node_modules at the repo root, one folder up.
    root: path.join(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] },
    ];
  },
};

export default nextConfig;
