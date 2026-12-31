import { IMAGES_KEY } from "@/lib/forms/slide-pictures";
import { createPictureHandles, settled, takePicture, wholeSize } from "@/components/pictureHandles";
import { moveAttribute, MOVES_KEY, placementOf, type PicturePlacement } from "@/lib/forms/picture-place";
import { atMost, nextSize, PICTURE_SIZES, SIZES_KEY, sizeOf, TEXT_SIZES, within } from "@/lib/forms/text-size";

/**
 * Typing on the slides of a single-file template, on the Edit page.
 *
 * The engine marks each text with `data-edit`, the path it is saved under (see
 * lib/engine/simple/slide-text.ts). A text is editable when the slide shows it
 * as saved. One the template reshapes (a date written out) is changed in the
 * form instead: clicking it asks the editor to show its field.
 *
 * Pictures are marked with `data-edit-img` and moved by dragging them. A click selects one for the toolbar,
 * which resizes it (as do the corners of the box around it) or opens the window that changes it; so does a double click.
 * An empty place opens the window at once.
 *
 * The slides follow the values: whatever changes them (typing in the form, undo)
 * is shown at once, except what only the engine can draw, which waits for a save.
 */

/** What the toolbar shows about the text being typed on, or the picture chosen. */
export interface SlideTypingState {
  isPicture: boolean;
  /** `fixed`: the text can't be made bold, or its design already is. */
  bold: "on" | "off" | "fixed";
  /** 1 is the size of the design. */
  size: number;
  /** The size at which a picture cut by its frame is seen whole; null for any
   *  other. */
  whole: number | null;
  /** Is there another wording, or size, to go back to? */
  canRestore: boolean;
}

export interface SlideMarkEditing {
  /** Hand over the text being typed, without waiting for a pause. */
  commit: () => void;
  toggleBold: () => void;
  /** One step bigger (1) or smaller (-1). */
  resize: (direction: 1 | -1) => void;
  /** The chosen picture whole in its frame, or filling it again. */
  toggleWhole: () => void;
  /** Open the window for the chosen picture. */
  changePicture: () => void;
  /** Is a picture being moved or resized? The slides must then stay. */
  isDragging: () => boolean;
  /** The chosen picture, to choose it again on slides loaded anew. */
  chosenPicture: () => ChosenPicture | null;
  chooseAgain: (chosen: ChosenPicture) => void;
  /** Paste on the chosen picture. */
  paste: (data: DataTransfer | null) => void;
  /** Back to the wording of the template, or of the record, and to the size of
   *  the design. */
  restore: () => void;
  /** Show the values as they are now. `revert` after an undo or redo: the text
   *  being typed on changes too, and a change out of sight is scrolled to. */
  refresh: (revert?: boolean) => void;
  stop: () => void;
}


/** A new value for a path; undefined takes the template's own again. */
export type SlideEdit = [path: string[], value: unknown];

/** The same picture can be on several slides. */
export interface ChosenPicture {
  mark: string;
  index: number;
}

/** A picture that was clicked. */
export interface SlidePicture {
  path: string[];
  /** The address of what the slide shows there now. */
  shown: string;
}

export interface SlideMarkHandlers {
  accent: string;
  hints: { edit: string; reveal: string; picture: string; resize: string };
  /** The proposal's values as they are now, saved or not. */
  values: () => Record<string, unknown>;
  /** What the record the proposal was made from says at `path`, if known. */
  source: (path: string[]) => unknown;
  /** Several edits are one step of the history. */
  onEdit: (...edits: SlideEdit[]) => void;
  onReveal: (key: string) => void;
  /** A picture was dragged but fills its frame exactly that way. */
  onStuck: () => void;
  onPicture: (picture: SlidePicture) => void;
  /** Something was pasted, on the chosen picture if there is one. */
  onPaste: (data: DataTransfer | null, picture: SlidePicture | null) => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Null when no text is being typed on and no picture is chosen. */
  onTyping: (state: SlideTypingState | null) => void;
}

/** In pixels: less is a click. */
const MOVE_DISTANCE = 4;
/** Dragged that far without moving, a picture needs an explanation. */
const STUCK_DISTANCE = 20;
const STYLE_ID = "proposalos-slide-mark-editing";
/** Texts that belong to the template: any of them can be reworded. */
const TEXTS_KEY = "_texts";
/** Same rule as the `richText` helper that shows it. */
const TYPING_PAUSE_MS = 500;
/** From this weight on, bold words would look like the others. */
const BOLD_WEIGHT = 600;
const BOLD = /\*\*(\S(?:.*?\S)?)\*\*/g;

const style = (accent: string) => `
[data-edit][contenteditable] { cursor: text; outline: 2px dashed transparent; outline-offset: 4px; border-radius: 2px; transition: outline-color .15s; }
[data-edit][contenteditable]:hover { outline-color: color-mix(in srgb, ${accent} 65%, transparent); }
[data-edit][contenteditable]:focus { outline: 2px solid ${accent}; }
[data-edit][contenteditable]:empty::before { content: "…"; opacity: .5; }
html[data-over-picture] * { cursor: move !important; }
html[data-over-picture="missing"] * { cursor: pointer !important; }
html[data-moving] * { cursor: grabbing !important; }
[data-edit-img][data-over]:not([data-chosen]) { outline: 6px solid ${accent}; outline-offset: -6px; }
[data-edit][data-edit-reveal] { cursor: pointer; }
[data-edit][data-edit-reveal]:hover { outline: 2px dotted color-mix(in srgb, ${accent} 45%, transparent); outline-offset: 4px; }
`;

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/** Browsers type some spaces as non-breaking ones. Those French typography
 *  wants, before `: ; ? ! »` and after `«`, are kept. */
const plainSpaces = (text: string) => text.replace(/(«)?\u00a0(?![:;?!»])/g, (space, quote) => (quote ? space : " "));

/** What is on the slide, as saved text: line breaks, and bold as `**bold**`.
 *  `lines`: the design shows the line breaks written in the text itself. */
function sourceOf(node: Node, lines: boolean): string {
  let text = "";
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      text += lines ? (child.textContent ?? "") : (child.textContent ?? "").replace(/[\r\n]+/g, " ");
      return;
    }
    const name = child.nodeName;
    if (name === "BR") {
      text += "\n";
      return;
    }
    const inner = sourceOf(child, lines);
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

/** Saved text as the engine shows it (its `boldText` and `richText` helpers). */
function htmlOf(text: string, bold: boolean, breaks: boolean): string {
  const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const marked = bold ? safe.replace(BOLD, "<strong>$1</strong>") : safe;
  return breaks ? marked.trim().replace(/\r?\n/g, "<br>") : marked;
}

/** The pieces a list of words or paragraphs is shown as (same rule as the
 *  `splitWords` and `splitParagraphs` helpers). */
function piecesOf(value: unknown, split: string): string[] {
  const parts = Array.isArray(value) ? value : typeof value === "string" ? value.split(split === "words" ? /[,\n]/ : /\n\s*\n/) : [];
  return parts.map((part) => String(part).trim()).filter(Boolean);
}

export function read(values: unknown, path: string[]): unknown {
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

const isText = (value: unknown): value is string | number => typeof value === "string" || typeof value === "number";

interface SlideText {
  element: HTMLElement;
  commit: () => void;
  show: () => boolean;
  /** Show the saved size; true when it was another one. */
  showSize: () => boolean;
  mark: string;
  path: string[];
}

/** Make the marked texts of `doc` editable. */
export function enableSlideMarkEditing(doc: Document, handlers: SlideMarkHandlers): SlideMarkEditing {
  if (!doc.getElementById(STYLE_ID)) {
    const element = doc.createElement("style");
    element.id = STYLE_ID;
    element.textContent = style(handlers.accent);
    doc.head.appendChild(element);
  }
  const stop = new AbortController();
  const { signal } = stop;
  const texts = new Map<Element, SlideText>();
  /** The pieces of each split text, by its value. Blanks are kept, so that the
   *  others keep their number. */
  const pieces = new Map<string, Map<unknown, string[]>>();

  function piecesAt(mark: string, path: string[], split: string): string[] {
    const value = read(handlers.values(), path);
    const known = pieces.get(mark) ?? new Map<unknown, string[]>();
    pieces.set(mark, known);
    const list = known.get(value) ?? piecesOf(value, split);
    known.set(value, list);
    return list;
  }

  const typedOn = (): SlideText | undefined => (doc.activeElement ? texts.get(doc.activeElement) : undefined);

  function boldState(): SlideTypingState["bold"] {
    const element = typedOn()?.element;
    if (!element || element.dataset.editBold !== "1") return "fixed";
    if (Number(doc.defaultView?.getComputedStyle(element).fontWeight) >= BOLD_WEIGHT) return "fixed";
    return doc.queryCommandState("bold") ? "on" : "off";
  }

  /** The picture chosen for the toolbar. */
  let picture: HTMLImageElement | null = null;

  function choose(image: HTMLImageElement | null): void {
    if (image === picture) return;
    picture?.removeAttribute("data-chosen");
    picture = image;
    picture?.setAttribute("data-chosen", "");
    report();
    placeHandles();
  }

  /** Where the chosen picture is while it, or its corner, is dragged. */
  let dragged: PicturePlacement | null = null;
  const placeOf = (mark: string): PicturePlacement =>
    dragged !== null && mark === picture?.dataset.editImg ? dragged : placementOf(handlers.values(), mark);
  const markOf = (image: HTMLImageElement | null): string => image?.dataset.editImg ?? "";

  const handles = createPictureHandles(doc, handlers.accent, {
    title: handlers.hints.resize,
    onDrag(size) {
      if (!picture) return;
      dragged = settled(picture, { ...placementOf(handlers.values(), markOf(picture)), size: within(size, PICTURE_SIZES) });
      refresh();
    },
    onDrop(size) {
      dragged = null;
      if (size === null) refresh();
      else keepSize(within(size, PICTURE_SIZES));
    },
  });
  const placeHandles = (): void => handles.place(picture, placeOf(markOf(picture)));

  function keepPlace(image: HTMLImageElement, place: PicturePlacement): void {
    const mark = markOf(image);
    const before = placementOf(handlers.values(), mark);
    const { size, x, y } = settled(image, place);
    const edits: SlideEdit[] = [];
    if (size !== before.size) edits.push([[SIZES_KEY, mark], size === 1 ? undefined : size]);
    if (x !== before.x || y !== before.y) edits.push([[MOVES_KEY, mark], x === 0 && y === 0 ? undefined : { x, y }]);
    if (edits.length > 0) handlers.onEdit(...edits);
    refresh(true);
  }

  /** Keep a size for the text being typed on, or the chosen picture. */
  function keepSize(size: number): void {
    const target = chosen();
    if (!target) return;
    if (target.isPicture && picture) return keepPlace(picture, { ...placementOf(handlers.values(), target.mark), size });
    if (size !== sizeOf(handlers.values(), target.mark, target.limits)) {
      handlers.onEdit([[SIZES_KEY, target.mark], size === 1 ? undefined : size]);
    }
    refresh(true);
  }

  /** Rounded down, so that nothing is cut. */
  function wholeOf(image: HTMLImageElement): number | null {
    const size = wholeSize(image);
    return size === null ? null : atMost(size, PICTURE_SIZES);
  }

  function toggleWhole(): void {
    const whole = picture && wholeOf(picture);
    if (picture && whole !== null) keepSize(placeOf(markOf(picture)).size <= whole ? 1 : whole);
  }

  /** What the toolbar works on. */
  function chosen() {
    const text = typedOn();
    if (text) return { mark: text.mark, path: text.path, limits: TEXT_SIZES, isPicture: false };
    if (!picture) return null;
    return { mark: picture.dataset.editImg ?? "", path: pathOf(picture), limits: PICTURE_SIZES, isPicture: true };
  }

  const pathOf = (image: HTMLImageElement): string[] => (image.dataset.editImg ?? "").split("/").map(decodeURIComponent);
  const pictureOf = (image: HTMLImageElement): SlidePicture => ({ path: pathOf(image), shown: image.currentSrc || image.src });
  const open = (image: HTMLImageElement): void => handlers.onPicture(pictureOf(image));
  const paste = (data: DataTransfer | null): void => handlers.onPaste(data, picture && pictureOf(picture));

  /** What "Original" puts back; none when it is there already. */
  function restoring({ mark, path }: { mark: string; path: string[] }): SlideEdit[] {
    const edits: SlideEdit[] = [];
    const current = read(handlers.values(), path);
    const ofTemplate = path[0] === TEXTS_KEY || path[0] === IMAGES_KEY;
    const own = ofTemplate ? undefined : handlers.source(path);
    if (ofTemplate ? current !== undefined : isText(own) && own !== "" && own !== current) edits.push([path, own]);
    const { size, x, y } = placementOf(handlers.values(), mark);
    if (size !== 1) edits.push([[SIZES_KEY, mark], undefined]);
    if (x !== 0 || y !== 0) edits.push([[MOVES_KEY, mark], undefined]);
    return edits;
  }

  function report(): void {
    const target = chosen();
    if (!target) return handlers.onTyping(null);
    const { isPicture, limits, mark } = target;
    handlers.onTyping({
      isPicture,
      bold: isPicture ? "fixed" : boldState(),
      size: isPicture ? placeOf(mark).size : sizeOf(handlers.values(), mark, limits),
      whole: isPicture && picture ? wholeOf(picture) : null,
      canRestore: restoring(target).length > 0,
    });
  }

  function resize(direction: 1 | -1): void {
    typedOn()?.commit();
    const target = chosen();
    if (!target) return;
    keepSize(nextSize(sizeOf(handlers.values(), target.mark, target.limits), direction, target.limits));
  }

  function restore(): void {
    typedOn()?.commit();
    const target = chosen();
    if (!target) return;
    const edits = restoring(target);
    if (edits.length === 0) return;
    handlers.onEdit(...edits);
    refresh(true);
  }

  /** Show the saved picture; true when the slide showed another one. Where one
   *  appears or goes, the slide changes too: the editor has it drawn again. */
  function showPicture(image: HTMLImageElement): boolean {
    if (image.dataset.editMissing === "1") return false;
    const path = pathOf(image);
    const place = placeOf(markOf(image));
    const size = place.size === 1 ? undefined : String(place.size);
    const move = moveAttribute(place) ?? undefined;
    const isPlacedAnew = image.dataset.pictureSize !== size || image.dataset.pictureMove !== move;
    if (size === undefined) delete image.dataset.pictureSize;
    else image.dataset.pictureSize = size;
    if (move === undefined) delete image.dataset.pictureMove;
    else image.dataset.pictureMove = move;
    image.style.setProperty("--picture-size", String(place.size));
    image.style.setProperty("--picture-dx", String(place.x));
    image.style.setProperty("--picture-dy", String(place.y));
    const value = read(handlers.values(), path);
    const own = image.dataset.editFallback ?? (path[0] === IMAGES_KEY ? path[1] : undefined);
    const next = typeof value === "string" && value ? value : own;
    if (next === undefined || image.getAttribute("src") === next) return isPlacedAnew;
    image.setAttribute("src", next);
    return true;
  }

  /** The picture under the pointer, unless a text to type on is above it. A
   *  picture is often covered, by a shade or by the box of a text. */
  function pictureUnder(event: MouseEvent): HTMLImageElement | null {
    for (const element of doc.elementsFromPoint(event.clientX, event.clientY)) {
      if (element.closest("[data-edit]")) return null;
      if (element.matches("img[data-edit-img]")) return element as HTMLImageElement;
    }
    return null;
  }

  let over: HTMLImageElement | null = null;
  function pointAt(image: HTMLImageElement | null): void {
    if (image === over) return;
    over?.removeAttribute("data-over");
    over = image;
    over?.setAttribute("data-over", "");
    if (image) doc.documentElement.setAttribute("data-over-picture", image.dataset.editMissing === "1" ? "missing" : "");
    else doc.documentElement.removeAttribute("data-over-picture");
    doc.documentElement.title = image ? handlers.hints.picture : "";
  }

  function refresh(revert = false): void {
    const changed = [...texts.values()].filter((text) => {
      const resized = text.showSize();
      return ((revert || text !== typedOn()) && text.show()) || resized;
    });
    const pictures = [...doc.querySelectorAll<HTMLImageElement>("img[data-edit-img]")].filter(showPicture);
    (doc.defaultView as (Window & { placePictures?: () => void }) | null)?.placePictures?.();
    report();
    placeHandles();
    const moved = [...changed.map(({ element }) => element), ...pictures];
    if (!revert || moved.length === 0) return;
    const height = doc.defaultView?.innerHeight ?? 0;
    const inSight = moved.some((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return bottom > 0 && top < height;
    });
    if (inSight) return;
    const top = moved[0].getBoundingClientRect().top - height / 2;
    doc.defaultView?.scrollBy({ top, behavior: "smooth" });
  }

  /** With only the caret in a word, bold applies to that word. */
  function selectWord(): void {
    const selection = doc.getSelection();
    const node = selection?.anchorNode;
    if (!selection?.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE) return;
    const text = node.textContent ?? "";
    const letters = /[\p{L}\p{N}'’-]/u;
    let start = selection.anchorOffset;
    let end = start;
    while (start > 0 && letters.test(text[start - 1])) start--;
    while (end < text.length && letters.test(text[end])) end++;
    if (start < selection.anchorOffset && end > selection.anchorOffset) selection.setBaseAndExtent(node, start, node, end);
  }

  function toggleBold(): void {
    const text = typedOn();
    if (!text || boldState() === "fixed") return;
    selectWord();
    const words = doc.getSelection()?.isCollapsed === false;
    doc.execCommand("styleWithCSS", false, "false");
    doc.execCommand("bold");
    if (words) text.commit();
    report();
  }

  doc.querySelectorAll<HTMLElement>("[data-edit]").forEach((element) => {
    const mark = element.dataset.edit ?? "";
    const path = mark.split("/").map(decodeURIComponent);
    const split = element.dataset.editSplit;
    const part = Number(element.dataset.editPart);
    const rich = element.dataset.editRich === "1";
    const bold = rich || element.dataset.editBold === "1";
    const original = path[0] === TEXTS_KEY ? (element.dataset.editOriginal ?? element.innerHTML) : null;
    // The design keeps the line breaks of the text (`whitespace-pre-line`).
    const lines = /^(pre|break-spaces)/.test(doc.defaultView?.getComputedStyle(element).whiteSpace ?? "");
    const on = <K extends keyof HTMLElementEventMap>(type: K, run: (event: HTMLElementEventMap[K]) => void) =>
      element.addEventListener(type, run, { signal });

    const saved = () => (split ? piecesAt(mark, path, split)[part] : read(handlers.values(), path));
    const first = saved();
    const reshaped = element.dataset.editReshaped === "1" && collapse(String(first)) !== collapse(element.textContent ?? "");
    if (original === null && (!isText(first) || reshaped)) {
      element.setAttribute("data-edit-reveal", "");
      element.title = handlers.hints.reveal;
      on("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        handlers.onReveal(path[0]);
      });
      return;
    }

    const typed = () => plainSpaces(bold ? sourceOf(element, lines) : (element.textContent ?? "")).trim();
    const html = () => {
      const value = saved();
      if (value === undefined && original !== null) return original;
      return isText(value) ? htmlOf(String(value), bold, rich) : "";
    };
    /** The text last handed over or shown: only another one is a change. */
    let known = typed();
    let pause: number | undefined;

    function commit(): void {
      window.clearTimeout(pause);
      const text = typed();
      if (text === known) return;
      known = text;
      if (!split) {
        const isNumber = typeof read(handlers.values(), path) === "number" && text !== "" && Number.isFinite(Number(text));
        handlers.onEdit([path, isNumber ? Number(text) : text]);
        return;
      }
      const current = read(handlers.values(), path);
      const list = piecesAt(mark, path, split).slice();
      list[part] = text;
      const kept = list.filter(Boolean);
      const next = Array.isArray(current) ? kept : kept.join(split === "words" ? ", " : "\n\n");
      pieces.get(mark)?.set(next, list);
      handlers.onEdit([path, next]);
    }

    /** Show the saved value; true when the slide showed another one. */
    function show(): boolean {
      window.clearTimeout(pause);
      const box = doc.createElement("div");
      box.innerHTML = html();
      const next = plainSpaces(bold ? sourceOf(box, lines) : (box.textContent ?? "")).trim();
      if (next === typed()) {
        known = next;
        return false;
      }
      element.innerHTML = box.innerHTML;
      known = typed();
      if (doc.activeElement === element) {
        doc.getSelection()?.selectAllChildren(element);
        doc.getSelection()?.collapseToEnd();
      }
      return true;
    }
    function showSize(): boolean {
      const size = sizeOf(handlers.values(), mark, TEXT_SIZES);
      const next = size === 1 ? "" : `${size}em`;
      if (element.style.fontSize === next) return false;
      element.style.fontSize = next;
      return true;
    }
    texts.set(element, { element, mark, path, commit, show, showSize });

    element.setAttribute("contenteditable", bold ? "true" : "plaintext-only");
    element.spellcheck = true;
    element.title = handlers.hints.edit;
    let before: unknown;
    on("focus", () => {
      before = read(handlers.values(), path);
      choose(null);
      report();
    });
    // Links on slides would navigate away instead of placing the caret.
    on("click", (event) => event.preventDefault());
    on("keydown", (event) => {
      // The slides have shortcuts of their own (arrows, space).
      event.stopPropagation();
      const shortcut = event.ctrlKey || event.metaKey ? event.key.toLowerCase() : "";
      if (shortcut === "b") {
        event.preventDefault();
        toggleBold();
      } else if (shortcut === "z" || shortcut === "y") {
        event.preventDefault();
        if (shortcut === "y" || event.shiftKey) handlers.onRedo();
        else handlers.onUndo();
      } else if (event.key === "Escape") {
        window.clearTimeout(pause);
        if (read(handlers.values(), path) !== before) handlers.onEdit([path, before]);
        show();
        element.blur();
      } else if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        if (rich || lines) doc.execCommand("insertLineBreak");
        else element.blur();
      }
    });
    on("beforeinput", (event) => {
      // Italic, underline: the slides have no such text. The browser's own undo
      // knows nothing of the other changes.
      if (event.inputType.startsWith("history")) {
        event.preventDefault();
        if (event.inputType === "historyRedo") handlers.onRedo();
        else handlers.onUndo();
      } else if (event.inputType.startsWith("format") && event.inputType !== "formatBold") event.preventDefault();
    });
    on("input", () => {
      window.clearTimeout(pause);
      pause = window.setTimeout(commit, TYPING_PAUSE_MS);
    });
    on("paste", (event) => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text) return;
      event.stopPropagation();
      doc.execCommand("insertText", false, rich || lines ? text : text.replace(/\s*[\r\n]+\s*/g, " "));
    });
    on("drop", (event) => event.preventDefault());
    on("blur", () => {
      commit();
      handlers.onTyping(null);
    });
  });
  /** A click away from a text being typed on only ends the typing. */
  let endsTyping = false;
  doc.addEventListener("mousedown", () => void (endsTyping = typedOn() !== undefined), { capture: true, signal });
  doc.addEventListener("mousemove", (event) => press?.move || pointAt(typedOn() ? null : pictureUnder(event)), { signal });
  doc.documentElement.addEventListener("mouseleave", () => pointAt(null), { signal });
  doc.addEventListener(
    "click",
    (event) => {
      if (handles.owns(event.target)) return;
      if (hasMoved) {
        hasMoved = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const image = endsTyping ? null : pictureUnder(event);
      choose(image?.dataset.editMissing === "1" ? null : image);
      if (!image) return;
      event.preventDefault();
      event.stopPropagation();
      if (image.dataset.editMissing === "1") open(image);
    },
    { capture: true, signal }
  );
  /** The picture under the pressed pointer, moved once it goes far enough. */
  let press: { image: HTMLImageElement; x: number; y: number; move?: ReturnType<typeof takePicture> } | null = null;
  /** The click that ends a move means nothing more. */
  let hasMoved = false;
  const root = doc.documentElement;

  function endMove(event: PointerEvent | null): void {
    const { image, move, x, y } = press ?? {};
    press = null;
    if (!image || !move) return;
    root.removeAttribute("data-moving");
    const place = dragged;
    dragged = null;
    if (!event || !place) return refresh();
    const before = placementOf(handlers.values(), markOf(image));
    const isFar = Math.hypot(event.clientX - (x ?? 0), event.clientY - (y ?? 0)) > STUCK_DISTANCE;
    if (isFar && place.x === before.x && place.y === before.y) handlers.onStuck();
    keepPlace(image, place);
  }

  doc.addEventListener(
    "pointerdown",
    (event) => {
      hasMoved = false;
      const image = event.button === 0 && !handles.owns(event.target) ? pictureUnder(event) : null;
      press = image && image.dataset.editMissing !== "1" ? { image, x: event.clientX, y: event.clientY } : null;
    },
    { capture: true, signal }
  );
  doc.addEventListener(
    "pointermove",
    (event) => {
      if (!press) return;
      const [dx, dy] = [event.clientX - press.x, event.clientY - press.y];
      if (!press.move) {
        if (Math.hypot(dx, dy) < MOVE_DISTANCE) return;
        choose(press.image);
        press.move = takePicture(press.image, placeOf(markOf(press.image)));
        hasMoved = true;
        // The pointer can leave the slides and come back.
        root.setPointerCapture(event.pointerId);
        root.setAttribute("data-moving", "");
      }
      dragged = press.move(dx, dy);
      refresh();
    },
    { signal }
  );
  doc.addEventListener("pointerup", endMove, { signal });
  doc.addEventListener("pointercancel", () => endMove(null), { signal });
  // Not the browser's own dragging, of the image or of a selection.
  for (const type of ["dragstart", "selectstart"]) {
    doc.addEventListener(type, (event) => press && event.preventDefault(), { capture: true, signal });
  }
  // The box follows its picture: another one has another shape.
  const follow = (): void => {
    if (!picture) return;
    report();
    placeHandles();
  };
  doc.addEventListener("load", follow, { capture: true, signal });
  doc.defaultView?.addEventListener("resize", follow, { signal });
  // A text being typed on keeps the texts, and leaves pictures to this.
  doc.addEventListener("paste", (event) => paste(event.clipboardData), { signal });
  doc.addEventListener("dblclick", () => picture && open(picture), { signal });
  // Outside of a text, which has its own.
  doc.addEventListener(
    "keydown",
    (event) => {
      const shortcut = event.ctrlKey || event.metaKey ? event.key.toLowerCase() : "";
      if (shortcut === "z" || shortcut === "y") {
        event.preventDefault();
        if (shortcut === "y" || event.shiftKey) handlers.onRedo();
        else handlers.onUndo();
      } else if (event.key === "Escape") {
        if (press?.move) endMove(null);
        else choose(null);
      }
    },
    { signal }
  );
  // To follow the caret, a browser also scrolls inside a slide, which cuts its
  // overflow: its content would slip.
  doc.addEventListener(
    "scroll",
    ({ target }) => {
      if (!(target instanceof (doc.defaultView as Window & typeof globalThis).HTMLElement)) return;
      if (target === doc.documentElement || target === doc.body) return;
      if (doc.defaultView?.getComputedStyle(target).overflowY === "hidden") target.scrollTo(0, 0);
    },
    { capture: true, signal }
  );
  doc.addEventListener("selectionchange", () => typedOn() && report(), { signal });

  return {
    commit: () => typedOn()?.commit(),
    toggleBold,
    resize,
    restore,
    toggleWhole,
    isDragging: () => dragged !== null || press !== null,
    chosenPicture() {
      if (!picture) return null;
      const same = [...doc.querySelectorAll<HTMLImageElement>("img[data-edit-img]")].filter((image) => markOf(image) === markOf(picture));
      return { mark: markOf(picture), index: same.indexOf(picture) };
    },
    chooseAgain({ mark, index }) {
      const same = [...doc.querySelectorAll<HTMLImageElement>("img[data-edit-img]")].filter((image) => markOf(image) === mark);
      if (same[index] && same[index].dataset.editMissing !== "1") choose(same[index]);
    },
    changePicture: () => picture && open(picture),
    paste,
    refresh,
    stop() {
      typedOn()?.commit();
      pointAt(null);
      choose(null);
      handles.remove();
      stop.abort();
    },
  };
}
