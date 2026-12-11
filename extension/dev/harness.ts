// Entry point for the local test page: chrome stand in first, then the real content script.
import { defaultPolicy, normalizePolicy, type Policy } from "@aileakguard/detector";
import { background, local, session } from "./chrome-shim";
import "../src/content/index";

/** Helpers for trying policies from the test page and from the browser console. */
(window as unknown as { alg: unknown }).alg = {
  async setPolicy(patch: Partial<Policy>) {
    const current = normalizePolicy((await local.get("policy")) ?? defaultPolicy());
    await local.set("policy", normalizePolicy({ ...current, ...patch, actions: { ...current.actions, ...(patch.actions ?? {}) } }));
  },
  resetPolicy: () => local.remove("policy"),
  connect: (dashboardUrl: string, enrollmentKey: string, team = "") =>
    background.handle({ type: "connect", config: { dashboardUrl, enrollmentKey, team } }),
  flush: () => background.flush(),
  status: () => background.handle({ type: "status" }),
  vault: () => session.dump(),
  queue: () => local.get("queue"),
};
