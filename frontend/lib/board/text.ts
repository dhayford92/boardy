/**
 * Collaborative text (M5d2, ADR-028). Note/text values and shape labels are `Y.Text` under their
 * existing keys (`value` / `text`), so two people typing in one note merge character by character.
 * `Y.Map.toJSON()` turns a Y.Text into a plain string, so everything that reads layers
 * (renderers, export, find, older clients) still sees a string. Plain strings written before
 * M5d2 are upgraded to Y.Text the first time someone edits them.
 */
import * as Y from "yjs";
import { LOCAL_ORIGIN, layersMap } from "./store";

/** Keys holding collaborative text. Frame titles and connector labels stay plain strings. */
export const COLLAB_TEXT_KEYS = new Set(["value", "text"]);

/** The single edit that turns `a` into `b`: common prefix/suffix, replace the middle. */
export function diffText(a: string, b: string): { index: number; remove: number; insert: string } {
  let start = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a[start] === b[start]) start++;
  let end = 0;
  while (end < max - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { index: start, remove: a.length - start - end, insert: b.slice(start, b.length - end) };
}

/**
 * Apply the user's edit (`prev` → `next`, as seen in their editor) to the layer's Y.Text.
 * Applying the *difference* rather than overwriting keeps other people's concurrent typing.
 */
export function editText(doc: Y.Doc, id: string, key: string, prev: string, next: string) {
  const layer = layersMap(doc).get(id);
  if (!layer) return;
  doc.transact(() => {
    let text = layer.get(key);
    if (!(text instanceof Y.Text)) {
      // Lazy upgrade: start from the stored string (it may differ from `prev` if someone
      // overwrote it meanwhile; positions are clamped below).
      const upgraded = new Y.Text(typeof text === "string" ? text : "");
      layer.set(key, upgraded);
      text = upgraded;
    }
    const y = text as Y.Text;
    const { index, remove, insert } = diffText(prev, next);
    const at = Math.min(index, y.length);
    if (remove) y.delete(at, Math.min(remove, y.length - at));
    if (insert) y.insert(at, insert);
  }, LOCAL_ORIGIN);
}

// ==== caret ====================================================================
// The editor is a contentEditable element. Browsers represent line breaks as "\n" in text
// nodes, <br> elements, or (without plaintext-only) <div> blocks. These helpers read the text
// and the caret with one consistent model, so offsets line up with the string we store.

function walk(root: Node, visit: (node: Node, text: string) => boolean | void): void {
  let first = true;
  const rec = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) return !!visit(node, node.nodeValue ?? "");
    if (node.nodeName === "BR") return !!visit(node, "\n");
    const block = node !== root && (node.nodeName === "DIV" || node.nodeName === "P");
    if (block && !first && visit(node, "\n")) return true; // a block after content starts a line
    for (const child of Array.from(node.childNodes)) {
      if (rec(child)) return true;
      first = false;
    }
    return false;
  };
  rec(root);
}

/** The editor's text, line breaks as "\n". */
export function readText(root: HTMLElement): string {
  let out = "";
  walk(root, (_, t) => {
    out += t;
  });
  // A lone trailing <br> is how browsers keep an empty last line visible; it isn't content.
  return root.lastChild?.nodeName === "BR" && out.endsWith("\n") ? out.slice(0, -1) : out;
}

/** Caret position as a character offset into readText(), or null if the caret is elsewhere. */
export function caretOffset(root: HTMLElement): number | null {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0 || !root.contains(sel.focusNode)) return null;
  // Measure everything before the caret with the same text model as readText().
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(sel.focusNode!, sel.focusOffset);
  const before = document.createElement("div");
  before.appendChild(range.cloneContents());
  let offset = 0;
  walk(before, (_, t) => {
    offset += t.length;
  });
  return offset;
}

/** Put the caret at a character offset (clamped). */
export function setCaret(root: HTMLElement, offset: number): void {
  const sel = document.getSelection();
  if (!sel) return;
  let left = Math.max(0, offset);
  let placed = false;
  walk(root, (node, t) => {
    if (node.nodeType === Node.TEXT_NODE && left <= t.length) {
      sel.collapse(node, left);
      placed = true;
      return true;
    }
    left -= t.length;
  });
  if (!placed) {
    sel.selectAllChildren(root);
    sel.collapseToEnd();
  }
}

/** Where a caret at `offset` in `a` ends up after `a` becomes `b` (someone else's edit). */
export function transformOffset(offset: number, a: string, b: string): number {
  const { index, remove, insert } = diffText(a, b);
  if (offset <= index) return offset;
  if (offset >= index + remove) return offset + insert.length - remove;
  return index + insert.length; // inside replaced text: after the replacement
}
