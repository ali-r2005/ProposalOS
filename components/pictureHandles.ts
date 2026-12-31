/**
 * The box around the picture chosen on a slide, with corners to drag. It follows
 * what is seen of the picture, not its `<img>`, which can be larger (a logo in a
 * wide space) or smaller (a photo that fills its frame, and is cut by it).
 */

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Shape {
  /** What is seen of the picture. */
  seen: Box;
  /** The point that stays in place when the size changes. */
  anchor: { x: number; y: number };
  /** Where that point is in the picture, from 0 to 1. */
  side: { x: number; y: number };
}

const HANDLE = 14;

/** Fills its frame, which cuts what is too much (see `pictureSizeCss`). */
export const fillsFrame = (image: HTMLImageElement): boolean => image.classList.contains("object-cover");

function scales(image: HTMLImageElement, width: number, height: number): [smallest: number, largest: number] | null {
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth || !naturalHeight || !width || !height) return null;
  const [a, b] = [width / naturalWidth, height / naturalHeight];
  return [Math.min(a, b), Math.max(a, b)];
}

/** The size at which a picture that fills its frame is seen whole. */
export function wholeSize(image: HTMLImageElement): number | null {
  const found = fillsFrame(image) ? scales(image, image.offsetWidth, image.offsetHeight) : null;
  return found && found[0] / found[1];
}

function shapeOf(image: HTMLImageElement, size: number): Shape {
  const frame = image.getBoundingClientRect();
  const style = image.ownerDocument.defaultView?.getComputedStyle(image);
  const number = (text: string | undefined, otherwise: number) => {
    const value = parseFloat(text ?? "");
    return Number.isFinite(value) ? value : otherwise;
  };
  const side = { x: number(style?.getPropertyValue("--picture-x"), 0.5), y: number(style?.getPropertyValue("--picture-y"), 0.5) };
  const [px, py] = (style?.objectPosition ?? "").split(" ").map((part) => (part.endsWith("%") ? number(part, 50) / 100 : 0.5));
  const fills = fillsFrame(image);
  const found = fills || style?.objectFit === "contain" ? scales(image, frame.width, frame.height) : null;
  if (!found) {
    return { seen: frame, side, anchor: { x: frame.left + frame.width * side.x, y: frame.top + frame.height * side.y } };
  }

  const scale = found[fills ? 1 : 0];
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  const left = frame.left + (frame.width - width) * (px ?? 0.5);
  const top = frame.top + (frame.height - height) * (py ?? 0.5);
  if (!fills) {
    return {
      seen: { left, top, right: left + width, bottom: top + height },
      side,
      anchor: { x: frame.left + frame.width * side.x, y: frame.top + frame.height * side.y },
    };
  }
  const anchor = { x: left + width * side.x, y: top + height * side.y };
  return {
    seen: {
      left: Math.max(frame.left, anchor.x - width * size * side.x),
      top: Math.max(frame.top, anchor.y - height * size * side.y),
      right: Math.min(frame.right, anchor.x + width * size * (1 - side.x)),
      bottom: Math.min(frame.bottom, anchor.y + height * size * (1 - side.y)),
    },
    side,
    anchor,
  };
}

export interface PictureHandles {
  /** Put the box around this picture; null hides it. */
  place: (image: HTMLImageElement | null, size: number) => void;
  owns: (target: EventTarget | null) => boolean;
  remove: () => void;
}

export function createPictureHandles(
  doc: Document,
  accent: string,
  handlers: {
    title: string;
    /** The size being tried while dragging. */
    onDrag: (size: number) => void;
    /** The size to keep, or null when the drag was given up. */
    onDrop: (size: number | null) => void;
  }
): PictureHandles {
  const box = doc.createElement("div");
  box.setAttribute("data-picture-box", "");
  box.style.cssText = `position:absolute;z-index:2147483000;pointer-events:none;box-sizing:border-box;border:2px solid ${accent};display:none`;
  let current: { image: HTMLImageElement; size: number } | null = null;
  let drag: { size: number; next: number; distance: number; anchor: Shape["anchor"] } | null = null;

  const corners = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
  ].map(({ x, y }) => {
    const handle = doc.createElement("div");
    handle.title = handlers.title;
    handle.dataset.corner = `${x}${y}`;
    handle.style.cssText =
      `position:absolute;left:${x * 100}%;top:${y * 100}%;width:${HANDLE}px;height:${HANDLE}px;margin:${-HANDLE / 2}px;box-sizing:border-box;` +
      `border:2px solid ${accent};border-radius:50%;background:white;pointer-events:auto;touch-action:none;cursor:${x === y ? "nwse" : "nesw"}-resize`;
    const distanceTo = (event: PointerEvent, anchor: Shape["anchor"]) => Math.hypot(event.clientX - anchor.x, event.clientY - anchor.y);
    handle.addEventListener("mousedown", (event) => event.preventDefault());
    handle.addEventListener("dblclick", (event) => event.stopPropagation());
    handle.addEventListener("pointerdown", (event) => {
      if (!current || event.button !== 0) return;
      const { anchor } = shapeOf(current.image, current.size);
      drag = { size: current.size, next: current.size, anchor, distance: Math.max(1, distanceTo(event, anchor)) };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener("pointermove", (event) => {
      if (!drag) return;
      drag.next = (drag.size * distanceTo(event, drag.anchor)) / drag.distance;
      handlers.onDrag(drag.next);
    });
    const end = (isKept: boolean) => () => {
      if (!drag) return;
      const { size, next } = drag;
      drag = null;
      handlers.onDrop(isKept && next !== size ? next : null);
    };
    handle.addEventListener("pointerup", end(true));
    handle.addEventListener("pointercancel", end(false));
    box.append(handle);
    return { x, y, handle };
  });
  doc.body.append(box);

  return {
    place(image, size) {
      current = image && { image, size };
      box.style.display = image ? "block" : "none";
      if (!image) return;
      const { seen, side } = shapeOf(image, size);
      const view = doc.defaultView;
      box.style.left = `${seen.left + (view?.scrollX ?? 0)}px`;
      box.style.top = `${seen.top + (view?.scrollY ?? 0)}px`;
      box.style.width = `${Math.max(0, seen.right - seen.left)}px`;
      box.style.height = `${Math.max(0, seen.bottom - seen.top)}px`;
      // A side that stays in place has nothing to drag.
      for (const { x, y, handle } of corners) handle.style.display = x === side.x || y === side.y ? "none" : "block";
    },
    owns: (target) => target !== null && box.contains(target as Node),
    remove: () => box.remove(),
  };
}
