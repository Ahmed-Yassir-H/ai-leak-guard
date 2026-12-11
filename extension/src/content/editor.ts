// Reading and writing the chat box. AI sites use either a plain <textarea> or a
// rich editor (ProseMirror on ChatGPT and Claude, Quill on Gemini). Rich editors
// keep their own copy of the text, so setting innerHTML would be ignored or
// break them. Instead we hand them a paste event, which they all handle, and
// fall back to execCommand("insertText"), which fires the input events that
// React and friends listen for.

export type TextField = HTMLTextAreaElement | HTMLInputElement;
export type Editor = TextField | HTMLElement;

const TEXT_INPUT_TYPES = new Set(["", "text", "search", "url", "email"]);

export function isTextField(el: Element): el is TextField {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type));
}

/** The editable box an event happened in, or null. */
export function editorFrom(target: EventTarget | null): Editor | null {
  if (!(target instanceof Element)) return null;
  if (isTextField(target)) return target;
  const host = target.closest<HTMLElement>('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  if (!host) return null;
  // Use the outermost editable element: the editor root, not a paragraph inside it.
  let root = host;
  while (root.parentElement?.isContentEditable) root = root.parentElement;
  return root;
}

export function getText(editor: Editor): string {
  return isTextField(editor) ? editor.value : editor.innerText;
}

export interface SavedSelection {
  editor: Editor;
  start?: number;
  end?: number;
  range?: Range;
}

export function saveSelection(editor: Editor): SavedSelection {
  if (isTextField(editor)) return { editor, start: editor.selectionStart ?? editor.value.length, end: editor.selectionEnd ?? editor.value.length };
  const sel = window.getSelection();
  const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : undefined;
  return { editor, range: range && editor.contains(range.commonAncestorContainer) ? range : undefined };
}

export function restoreSelection(saved: SavedSelection) {
  const { editor } = saved;
  editor.focus({ preventScroll: true });
  if (isTextField(editor)) {
    if (saved.start !== undefined) editor.setSelectionRange(saved.start, saved.end ?? saved.start);
    return;
  }
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  if (saved.range) sel.addRange(saved.range);
  else {
    const end = document.createRange();
    end.selectNodeContents(editor);
    end.collapse(false);
    sel.addRange(end);
  }
}

function setNativeValue(field: TextField, value: string) {
  // React tracks the value through the prototype's setter; calling it makes React see the change.
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Insert text at the current selection, the way the site expects. `ours` marks
 * the synthetic paste event so our own paste listener lets it through.
 */
export function insertText(editor: Editor, text: string, ours: WeakSet<Event>) {
  editor.focus({ preventScroll: true });
  if (isTextField(editor)) {
    if (document.execCommand("insertText", false, text)) return;
    const start = editor.selectionStart ?? editor.value.length;
    const end = editor.selectionEnd ?? start;
    setNativeValue(editor, editor.value.slice(0, start) + text + editor.value.slice(end));
    editor.setSelectionRange(start + text.length, start + text.length);
    return;
  }
  const data = new DataTransfer();
  data.setData("text/plain", text);
  const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true });
  ours.add(paste);
  editor.dispatchEvent(paste);
  if (!paste.defaultPrevented) document.execCommand("insertText", false, text);
}

/** Replace everything in the box (used when a typed message is redacted before sending). */
export function replaceAll(editor: Editor, text: string, ours: WeakSet<Event>) {
  editor.focus({ preventScroll: true });
  if (isTextField(editor)) {
    editor.select();
  } else {
    const range = document.createRange();
    range.selectNodeContents(editor);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }
  insertText(editor, text, ours);
}
