// Runs automatically after `npm install` (the "prepare" script). Tells git to
// use the hooks in .githooks/, so the secret check runs before every commit.
// Silently does nothing where there is no git (for example some CI builds).
import { execSync } from "node:child_process";

try {
  execSync("git rev-parse --is-inside-work-tree", { stdio: "ignore" });
  execSync("git config core.hooksPath .githooks", { stdio: "ignore" });
} catch {
  // not a git checkout: nothing to set up
}
