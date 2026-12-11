// Puts real values back into the page where the AI's answer shows a
// placeholder like [CUSTOMER_1]. Only the text the employee sees changes: the
// chat box keeps placeholders, so nothing real is sent on the next message.
//
// Only text node contents are changed (never the page structure), because the
// AI sites are React apps that keep references to those nodes and keep
// updating them while an answer streams in. Restored values get a soft
// highlight through the CSS Custom Highlight API, which also leaves the page
// structure alone.
import { PLACEHOLDER_RE, type PlaceholderVault } from "@aileakguard/detector";
import { isOurUi } from "./ui";

const HIGHLIGHT = "ai-leak-guard-restored";
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "CODE-EDITOR"]);

function skip(node: Node): boolean {
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if ((el as HTMLElement).isContentEditable) return true; // the chat box: keep placeholders there
  return isOurUi(el);
}

function setupHighlight(): Highlight | null {
  try {
    if (!("highlights" in CSS)) return null;
    const highlight = new Highlight();
    CSS.highlights.set(HIGHLIGHT, highlight);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`::highlight(${HIGHLIGHT}) { background-color: rgb(250 204 21 / 0.35); }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return highlight;
  } catch {
    return null;
  }
}

export function startRestorer(getVault: () => PlaceholderVault | null): { rescan: () => void; stop: () => void } {
  const highlight = setupHighlight();
  const pending = new Set<Node>();
  let scheduled = false;
  let passes = 0;

  function restoreTextNode(node: Text, vault: PlaceholderVault) {
    const text = node.nodeValue;
    if (!text || !text.includes("[") || skip(node)) return;
    const inserted: Array<[number, number]> = [];
    let out = "";
    let last = 0;
    for (const m of text.matchAll(PLACEHOLDER_RE)) {
      const value = vault.lookup(m[0]);
      if (value === undefined) continue;
      out += text.slice(last, m.index);
      inserted.push([out.length, out.length + value.length]);
      out += value;
      last = m.index! + m[0].length;
    }
    if (!inserted.length) return;
    out += text.slice(last);
    node.nodeValue = out;
    if (highlight) {
      for (const [start, end] of inserted) {
        const range = new Range();
        range.setStart(node, start);
        range.setEnd(node, end);
        highlight.add(range);
      }
    }
  }

  function walk(root: Node, vault: PlaceholderVault) {
    if (root.nodeType === Node.TEXT_NODE) return restoreTextNode(root as Text, vault);
    if (skip(root)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) restoreTextNode(n as Text, vault);
  }

  function flush() {
    scheduled = false;
    const vault = getVault();
    const nodes = [...pending];
    pending.clear();
    if (!vault || vault.size === 0) return;
    for (const n of nodes) if (n.isConnected) walk(n, vault);
    // Now and then, drop highlight ranges whose text has left the page.
    if (highlight && ++passes % 50 === 0) {
      for (const r of [...highlight]) if (!(r as Range).startContainer.isConnected) highlight.delete(r);
    }
  }

  function queue(node: Node) {
    pending.add(node);
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  }

  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") queue(r.target);
      else for (const n of r.addedNodes) queue(n);
    }
  });

  const begin = () => {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    queue(document.body);
  };
  if (document.body) begin();
  else document.addEventListener("DOMContentLoaded", begin, { once: true });

  return {
    rescan: () => document.body && queue(document.body),
    stop: () => {
      observer.disconnect();
      CSS.highlights?.delete(HIGHLIGHT);
    },
  };
}
