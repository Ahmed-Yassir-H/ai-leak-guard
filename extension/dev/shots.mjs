// Takes the store screenshots (1280 x 800) and the small promo tile (440 x 280)
// into docs/store/screenshots, with a headless Edge or Chrome driven over the
// DevTools protocol. Needs, running locally:
//   node extension/dev/serve.mjs          the screenshot chat page (port 5174)
//   npm run dev -w dashboard              the dashboard with demo data (port 3000)
// and a production build in extension/dist. The dashboard shot signs in with
//   ALG_EMAIL=... ALG_PASSWORD=... node extension/dev/shots.mjs
// (a local test admin; nothing is stored). BROWSER=path picks the browser.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const outDir = path.join(repo, "docs", "store", "screenshots");
const dist = path.join(repo, "extension", "dist");
const browserPath = process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const CHAT = "http://127.0.0.1:5174/store-shots.html";
const DASHBOARD = process.env.DASHBOARD_URL || "http://localhost:3000";
const PORT = 9444;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(outDir, { recursive: true });
const profile = mkdtempSync(path.join(tmpdir(), "alg-shots-"));
const browser = spawn(browserPath, [
  "--headless=new",
  `--user-data-dir=${profile}`,
  `--load-extension=${dist}`,
  "--disable-features=DisableLoadExtensionCommandLineSwitch",
  `--remote-debugging-port=${PORT}`,
  "--no-first-run",
  "--hide-scrollbars",
  "about:blank",
]);

async function targets() {
  for (let i = 0; i < 50; i++) {
    try {
      return await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    } catch {
      await wait(200);
    }
  }
  throw new Error("browser did not start");
}

/** A small DevTools client for one tab. */
async function open(url, width = 1280, height = 800) {
  await targets();
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${url}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      const i = ++id;
      pending.set(i, r);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  await wait(2500);
  const tab = {
    send,
    eval: async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value,
    shot: async (name) => {
      const s = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(path.join(outDir, name), Buffer.from(s.result.data, "base64"));
      console.log(`  ${name}`);
    },
    key: async (key, code, keyCode) => {
      for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode, text: key === "Enter" ? "\r" : undefined });
    },
    /** Clicks a button by its label, including inside closed shadow roots (the extension's dialog). */
    click: async (label) => {
      const nodes = [];
      const walk = (n) => {
        nodes.push(n);
        for (const c of [...(n.children || []), ...(n.shadowRoots || [])]) walk(c);
      };
      walk((await send("DOM.getDocument", { depth: -1, pierce: true })).result.root);
      const text = (n) => (n.children || []).filter((c) => c.nodeType === 3).map((c) => c.nodeValue).join("");
      const btn = nodes.find((n) => n.nodeName === "BUTTON" && text(n).includes(label));
      if (!btn) throw new Error(`no button "${label}"`);
      const q = (await send("DOM.getBoxModel", { backendNodeId: btn.backendNodeId })).result.model.content;
      const x = (q[0] + q[2]) / 2;
      const y = (q[1] + q[5]) / 2;
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    },
    close: () => ws.close(),
  };
  return tab;
}

try {
  console.log("screenshots:");

  // 1 to 3: the chat page. Paste the sample, choose placeholders, send, read the answer.
  const chat = await open(CHAT);
  await chat.eval(`(() => {
    const box = document.getElementById("box"); box.focus();
    const dt = new DataTransfer(); dt.setData("text/plain", window.sampleText);
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  })()`);
  await wait(2500);
  await chat.shot("1-warning.png");
  await chat.click("Use placeholders");
  await wait(1200);
  await chat.shot("2-placeholders.png");
  await chat.key("Enter", "Enter", 13);
  await wait(2500);
  await chat.shot("3-answer.png");
  chat.close();

  // 4: the extension's settings page with its test area.
  // Edge's own built in extensions have background workers too: pick ours by its name.
  let extensionId;
  for (const sw of (await targets()).filter((t) => t.type === "service_worker" && t.url.startsWith("chrome-extension://"))) {
    const id = new URL(sw.url).host;
    const probe = await open(`chrome-extension://${id}/manifest.json`);
    const name = await probe.eval("document.body.innerText.includes('\"AI Leak Guard\"')");
    probe.close();
    if (name) extensionId = id;
  }
  if (!extensionId) throw new Error("AI Leak Guard is not loaded");
  const options = await open(`chrome-extension://${extensionId}/options.html`);
  await options.eval(`document.getElementById("example-btn").click()`);
  await wait(3000);
  await options.eval(`(() => { const b = document.getElementById("example-btn"); (b.closest("section") ?? b).scrollIntoView({ block: "start" }); window.scrollBy(0, -16); })()`);
  await wait(500);
  await options.shot("4-settings-test-area.png");
  options.close();

  // 5: the company dashboard.
  if (process.env.ALG_EMAIL && process.env.ALG_PASSWORD) {
    const dash = await open(`${DASHBOARD}/login`);
    await dash.eval(`(() => {
      const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
      set(document.querySelector("input[type=email]"), ${JSON.stringify(process.env.ALG_EMAIL)});
      set(document.querySelector("input[type=password]"), ${JSON.stringify(process.env.ALG_PASSWORD)});
      document.querySelector("button[type=submit]").click();
    })()`);
    await wait(4000);
    await dash.send("Page.navigate", { url: `${DASHBOARD}/overview?days=30` });
    await wait(4000);
    await dash.eval(`document.querySelectorAll("nextjs-portal").forEach((e) => e.remove())`); // the dev server's badge
    await dash.shot("5-dashboard.png");
    dash.close();
  } else {
    console.log("  (skipped 5-dashboard.png: set ALG_EMAIL and ALG_PASSWORD)");
  }

  // The small promo tile.
  const tile = await open(new URL("promo-tile.html", import.meta.url).href, 440, 280);
  await tile.shot("promo-tile-440x280.png");
  tile.close();
} finally {
  browser.kill();
  await wait(500);
  rmSync(profile, { recursive: true, force: true });
}
