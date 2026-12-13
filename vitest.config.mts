import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Server modules import "server-only" to stop them reaching the browser bundle.
      // Tests run them in plain Node, so the guard is replaced with an empty module.
      "server-only": fileURLToPath(new URL("./scripts/empty-module.js", import.meta.url)),
      "@aileakguard/detector": fileURLToPath(new URL("./packages/detector/src/index.ts", import.meta.url)),
      // "@/lib/db" style imports in the dashboard (matches "@" followed by a slash only).
      "@": fileURLToPath(new URL("./dashboard/src", import.meta.url)),
    },
  },
  test: {
    include: ["packages/**/test/**/*.test.ts", "extension/test/**/*.test.ts", "dashboard/test/**/*.test.ts"],
    environment: "node",
    // Password hashing (scrypt) is slow on purpose; sign in tests hash several times.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
