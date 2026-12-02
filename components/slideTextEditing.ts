/**
 * Text editing directly on the slides of the Edit page's preview.
 *
 * Template-agnostic: it relies only on the `data-field="<key>"` attribute that
 * components put on elements showing a value. An element is editable in place
 * when it shows a top-level text value exactly as saved (no markup inside), so
 * text the template builds from a value (a formatted date, one line of a list,
 * a computed label) is never edited by mistake: clicking it asks the editor to
 * show the matching field in the form instead.
 */

export interface SlideTextEditingHandlers {
  /** CSS colour of the outlines (the app's accent). */
  accent: string;
  /** A text value was edited on a slide (called when the edit is committed). */
  onEdit: (key: string, value: string | number) => void;
  /** A value shown on a slide can't be edited there: show its form field. */
  onReveal: (key: string) => void;
  /** Whether the form has a field to show for `key` (values the form hides,
   *  such as ones the template computes, get no click action). */
  canReveal: (key: string) => boolean;
}

const STYLE_ID = "proposalos-slide-text-editing";
/** Outlines that show what can be edited, in the app's accent colour. */
function editingStyle(accent: string): string {
  return `
[data-slide-edit] { cursor: text; outline: 2px dashed transparent; outline-offset: 4px; border-radius: 2px; transition: outline-color .15s; }
[data-slide-edit]:hover { outline-color: color-mix(in srgb, ${accent} 65%, transparent); }
[data-slide-edit]:focus { outline: 2px solid ${accent}; }
[data-slide-reveal] { cursor: pointer; }
[data-slide-reveal]:hover { outline: 2px dotted color-mix(in srgb, ${accent} 45%, transparent); outline-offset: 4px; }
`;
}

function shownValue(value: unknown): string | null {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** Keeps a number a number when the edited text is still a number. */
function parsedLike(original: unknown, text: string): string | number {
  if (typeof original === "number" && text.trim() !== "" && Number.isFinite(Number(text))) return Number(text);
  return text;
}

/** True while a value is being typed on a slide of `doc`. */
export function isEditingSlideText(doc: Document | null | undefined): boolean {
  return Boolean(doc?.activeElement?.hasAttribute("data-slide-edit"));
}

/**
 * Makes the preview document's values editable. `context` is read when the
 * document loads (the preview reloads after every save). Returns the cleanup.
 */
export function enableSlideTextEditing(
  doc: Document,
  context: Record<string, unknown>,
  handlers: SlideTextEditingHandlers
): () => void {
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = editingStyle(handlers.accent);
    doc.head.appendChild(style);
  }

  const cleanups: Array<() => void> = [];

  doc.querySelectorAll<HTMLElement>("[data-field]").forEach((el) => {
    const key = el.getAttribute("data-field") ?? "";
    if (!(key in context)) return;
    const value = context[key];
    const shown = shownValue(value);
    const editable = shown !== null && el.children.length === 0 && (el.textContent ?? "").trim() === shown;

    if (!editable) {
      if (!handlers.canReveal(key)) return;
      el.setAttribute("data-slide-reveal", "");
      el.title = "Edit in the form";
      const reveal = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        handlers.onReveal(key);
      };
      el.addEventListener("click", reveal);
      cleanups.push(() => el.removeEventListener("click", reveal));
      return;
    }

    const multiline = typeof value === "string" && value.includes("\n");
    let before = el.textContent ?? "";
    el.setAttribute("data-slide-edit", "");
    el.setAttribute("contenteditable", "plaintext-only");
    el.spellcheck = true;
    el.title = multiline ? "Click to edit · Esc to cancel" : "Click to edit · Enter to save · Esc to cancel";

    const onFocus = () => {
      before = el.textContent ?? "";
    };
    // Links on slides would navigate away instead of placing the caret.
    const onClick = (event: MouseEvent) => event.preventDefault();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        el.textContent = before;
        el.blur();
      } else if (event.key === "Enter" && !multiline) {
        event.preventDefault();
        el.blur();
      }
    };
    // Show the new text wherever the same value appears while typing.
    const onInput = () => {
      const text = el.textContent ?? "";
      doc.querySelectorAll<HTMLElement>(`[data-field="${CSS.escape(key)}"][data-slide-edit]`).forEach((other) => {
        if (other !== el) other.textContent = text;
      });
    };
    const onBlur = () => {
      const text = (el.textContent ?? "").trim();
      if (text === before.trim()) return;
      handlers.onEdit(key, parsedLike(value, text));
    };

    el.addEventListener("focus", onFocus);
    el.addEventListener("click", onClick);
    el.addEventListener("keydown", onKeyDown);
    el.addEventListener("input", onInput);
    el.addEventListener("blur", onBlur);
    cleanups.push(() => {
      el.removeEventListener("focus", onFocus);
      el.removeEventListener("click", onClick);
      el.removeEventListener("keydown", onKeyDown);
      el.removeEventListener("input", onInput);
      el.removeEventListener("blur", onBlur);
    });
  });

  return () => cleanups.forEach((cleanup) => cleanup());
}
