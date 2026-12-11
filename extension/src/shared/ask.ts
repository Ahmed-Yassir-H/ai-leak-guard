// One way for every part of the extension to message the background worker.
// A missing or refused answer becomes an Error with a readable message, so
// callers show it instead of crashing on `undefined` (which is what happened
// when the background refused the settings page in an older version).
import type { Request, ResponseMap } from "./protocol";

export async function ask<R extends Request>(req: R): Promise<ResponseMap[R["type"]]> {
  let res: unknown;
  try {
    res = await chrome.runtime.sendMessage(req);
  } catch {
    throw new Error("The extension's background part didn't answer. Reload the extension on the extensions page.");
  }
  if (res === undefined || res === null) throw new Error("No answer from the extension. Reload it on the extensions page.");
  if (typeof res === "object" && "error" in res) throw new Error(String((res as { error: unknown }).error));
  return res as ResponseMap[R["type"]];
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
