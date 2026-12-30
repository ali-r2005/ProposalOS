/**
 * Typing on the slides of a single-file template, on the Edit page.
 *
 * The engine marks each text with `data-edit`, the path it is saved under (see
 * lib/engine/simple/slide-text.ts). A text is editable when the slide shows it
 * as saved. One the template reshapes (a date written out) is changed in the
 * form instead: clicking it asks the editor to show its field.
 */

export interface SlideMarkHandlers {
  accent: string;
  hints: { edit: string; reveal: string };
  /** The proposal's values as they are now, saved or not. */
  values: () => Record<string, unknown>;
  onEdit: (path: string[], value: unknown) => void;
  onReveal: (key: string) => void;
}

const STYLE_ID = "proposalos-slide-mark-editing";
/** Texts that belong to the template: any of them can be reworded. */
const TEXTS_KEY = "_texts";
/** Same rule as the `richText` helper that shows it. */
const BOLD = /\*\*(\S(?:.*?\S)?)\*\*/g;

const style = (accent: string) => `
[data-edit][contenteditable] { cursor: text; outline: 2px dashed transparent; outline-offset: 4px; border-radius: 2px; transition: outline-color .15s; }
[data-edit][contenteditable]:hover { outline-color: color-mix(in srgb, ${accent} 65%, transparent); }
[data-edit][contenteditable]:focus { outline: 2px solid ${accent}; }
[data-edit][data-edit-reveal] { cursor: pointer; }
[data-edit][data-edit-reveal]:hover { outline: 2px dotted color-mix(in srgb, ${accent} 45%, transparent); outline-offset: 4px; }
`;

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/** Browsers type some spaces as non-breaking ones. Those French typography
 *  wants, before `: ; ? ! »` and after `«`, are kept. */
const plainSpaces = (text: string) => text.replace(/(«)?\u00a0(?![:;?!»])/g, (space, quote) => (quote ? space : " "));

/** What is on the slide, as saved text: line breaks, and bold as `**bold**`. */
function richSource(node: Node): string {
  let text = "";
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      text += (child.textContent ?? "").replace(/[\r\n]+/g, " ");
      return;
    }
    const name = child.nodeName;
    if (name === "BR") {
      text += "\n";
      return;
    }
    const inner = richSource(child);
    if (name === "STRONG" || name === "B") {
      text += inner
        .split("\n")
        .map((line) => line.replace(/^(\s*)(.*?)(\s*)$/, (_, before, words, after) => (words ? `${before}**${words}**${after}` : line)))
        .join("\n");
    } else if (name === "DIV" || name === "P") text += (text && !text.endsWith("\n") ? "\n" : "") + inner;
    else text += inner;
  });
  return text.replace(/\*{4}/g, "");
}

/** The pieces a list of words or paragraphs is shown as (same rule as the
 *  `splitWords` and `splitParagraphs` helpers). */
function piecesOf(value: unknown, split: string): string[] {
  const parts = Array.isArray(value) ? value : typeof value === "string" ? value.split(split === "words" ? /[,\n]/ : /\n\s*\n/) : [];
  return parts.map((part) => String(part).trim()).filter(Boolean);
}

function read(values: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined),
    values
  );
}

/** A copy of `target` with `value` at `path`. */
export function writeAt(target: unknown, [key, ...rest]: string[], value: unknown): unknown {
  if (key === undefined) return value;
  const copy = Array.isArray(target) ? target.slice() : { ...(target as Record<string, unknown> | undefined) };
  (copy as Record<string, unknown>)[key] = writeAt((copy as Record<string, unknown>)[key], rest, value);
  return copy;
}

/** Make the marked texts of `doc` editable. Returns the cleanup. */
export function enableSlideMarkEditing(doc: Document, handlers: SlideMarkHandlers): () => void {
  if (!doc.getElementById(STYLE_ID)) {
    const element = doc.createElement("style");
    element.id = STYLE_ID;
    element.textContent = style(handlers.accent);
    doc.head.appendChild(element);
  }
  const stop = new AbortController();
  /** The pieces of each split text, blanks kept so that numbers stay right. */
  const pieces = new Map<string, { from: unknown; list: string[] }>();

  function piecesAt(mark: string, path: string[], split: string): string[] {
    const value = read(handlers.values(), path);
    const known = pieces.get(mark);
    if (known && known.from === value) return known.list;
    const list = piecesOf(value, split);
    pieces.set(mark, { from: value, list });
    return list;
  }

  doc.querySelectorAll<HTMLElement>("[data-edit]").forEach((element) => {
    const mark = element.dataset.edit ?? "";
    const path = mark.split("/").map(decodeURIComponent);
    const { editSplit: split, editPart } = element.dataset;
    const part = Number(editPart);
    const rich = element.dataset.editRich === "1";
    const belongsToTemplate = path[0] === TEXTS_KEY;
    const on = <K extends keyof HTMLElementEventMap>(type: K, run: (event: HTMLElementEventMap[K]) => void) =>
      element.addEventListener(type, run, { signal: stop.signal });

    const shown = () => plainSpaces(rich ? richSource(element) : (element.textContent ?? "")).trim();
    const saved = split ? piecesAt(mark, path, split)[part] : read(handlers.values(), path);
    const isText = typeof saved === "string" || typeof saved === "number";
    const asShown = isText ? (rich ? String(saved).replace(BOLD, "$1") : String(saved)) : "";
    // `<br>` leaves no space in textContent, so spaces are not compared.
    const same = collapse(asShown).replace(/ /g, "") === collapse(element.textContent ?? "").replace(/ /g, "");
    if (!belongsToTemplate && !(isText && same)) {
      element.setAttribute("data-edit-reveal", "");
      element.title = handlers.hints.reveal;
      on("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        handlers.onReveal(path[0]);
      });
      return;
    }

    element.setAttribute("contenteditable", rich ? "true" : "plaintext-only");
    element.spellcheck = true;
    element.title = handlers.hints.edit;
    let before = "";
    let beforeHtml = "";
    on("focus", () => {
      before = shown();
      beforeHtml = element.innerHTML;
    });
    // Links on slides would navigate away instead of placing the caret.
    on("click", (event) => event.preventDefault());
    on("keydown", (event) => {
      // The slides have shortcuts of their own (arrows, space).
      event.stopPropagation();
      if (event.key === "Escape") {
        element.innerHTML = beforeHtml;
        element.blur();
      } else if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        if (rich) doc.execCommand("insertLineBreak");
        else element.blur();
      }
    });
    on("paste", (event) => {
      event.preventDefault();
      doc.execCommand("insertText", false, event.clipboardData?.getData("text/plain") ?? "");
    });
    on("drop", (event) => event.preventDefault());
    on("blur", () => {
      const text = shown();
      if (text === before) return;
      doc.querySelectorAll<HTMLElement>("[data-edit]").forEach((other) => {
        const twin = other !== element && other.dataset.edit === mark && other.dataset.editPart === editPart;
        if (twin && (other.dataset.editRich === "1") === rich && other.isContentEditable) other.innerHTML = element.innerHTML;
      });
      if (!split) {
        const isNumber = typeof saved === "number" && text !== "" && Number.isFinite(Number(text));
        handlers.onEdit(path, isNumber ? Number(text) : text);
        return;
      }
      const current = read(handlers.values(), path);
      const list = piecesAt(mark, path, split).slice();
      list[part] = text;
      const kept = list.filter(Boolean);
      const next = Array.isArray(current) ? kept : kept.join(split === "words" ? ", " : "\n\n");
      pieces.set(mark, { from: next, list });
      handlers.onEdit(path, next);
    });
  });

  return () => stop.abort();
}
