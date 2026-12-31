/**
 * The box around the picture chosen on a slide, with corners to drag. It follows
 * what is seen of the picture, not its `<img>`, which can be larger (a logo in a
 * wide space) or smaller (a photo that fills its frame, and is cut by it).
 */

import { toMove, type PicturePlacement } from "@/lib/forms/picture-place";

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Point {
  x: number;
  y: number;
}

interface Shape {
  /** The whole picture, with what its frame cuts. */
  full: Box;
  /** What is seen of it. */
  seen: Box;
  /** Where it can go. */
  room: Box;
  /** The point that stays in place when the size changes. */
  anchor: Point;
  /** Where that point is in the picture, from 0 to 1. */
  side: Point;
  /** What a move of 1 is on screen. */
  unit: Point;
}

const HANDLE = 14;

/** Fills its frame, which cuts what is too much (see `pictureCss`). */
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

/** The slide, or a smaller box around the picture that would cut it. */
function roomOf(image: HTMLImageElement): Box {
  const view = image.ownerDocument.defaultView;
  let box = image.parentElement;
  while (box?.parentElement && view?.getComputedStyle(box).overflow === "visible") box = box.parentElement;
  return (box ?? image).getBoundingClientRect();
}

function shapeOf(image: HTMLImageElement, { size, x, y }: PicturePlacement): Shape {
  const frame = image.getBoundingClientRect();
  const style = image.ownerDocument.defaultView?.getComputedStyle(image);
  const number = (text: string | undefined, otherwise: number) => {
    const value = parseFloat(text ?? "");
    return Number.isFinite(value) ? value : otherwise;
  };
  const side = { x: number(style?.getPropertyValue("--picture-x"), 0.5), y: number(style?.getPropertyValue("--picture-y"), 0.5) };
  const [px = 0.5, py = 0.5] = (image.dataset.picturePosition ?? style?.objectPosition ?? "")
    .split(" ")
    .map((part) => (part.endsWith("%") ? number(part, 50) / 100 : 0.5));
  const fills = fillsFrame(image);
  const found = fills || style?.objectFit === "contain" ? scales(image, frame.width, frame.height) : null;
  if (fills && found) {
    const unit = { x: image.naturalWidth * found[1], y: image.naturalHeight * found[1] };
    const left = frame.left + (frame.width - unit.x) * px + unit.x * ((1 - size) * side.x + x);
    const top = frame.top + (frame.height - unit.y) * py + unit.y * ((1 - size) * side.y + y);
    const full = { left, top, right: left + unit.x * size, bottom: top + unit.y * size };
    return {
      full,
      seen: {
        left: Math.max(frame.left, full.left),
        top: Math.max(frame.top, full.top),
        right: Math.min(frame.right, full.right),
        bottom: Math.min(frame.bottom, full.bottom),
      },
      room: frame,
      side,
      anchor: { x: left + unit.x * size * side.x, y: top + unit.y * size * side.y },
      unit,
    };
  }

  // Any other is resized and moved with its box, as it is on the slide now.
  let full: Box = frame;
  if (found) {
    const width = image.naturalWidth * found[0];
    const height = image.naturalHeight * found[0];
    const left = frame.left + (frame.width - width) * px;
    const top = frame.top + (frame.height - height) * py;
    full = { left, top, right: left + width, bottom: top + height };
  }
  return {
    full,
    seen: full,
    room: roomOf(image),
    side,
    anchor: { x: frame.left + frame.width * side.x, y: frame.top + frame.height * side.y },
    unit: { x: frame.width / size, y: frame.height / size },
  };
}

/** Closer to its place in the design, a picture goes back to it. */
const SNAP = 5;

/**
 * Takes hold of a picture: gives its placement for a distance on screen. It stays
 * whole in its room or, when it is larger, leaves no gap there. The place of the
 * design is always possible.
 */
export function takePicture(image: HTMLImageElement, from: PicturePlacement): (dx: number, dy: number) => PicturePlacement {
  const { full, room, unit } = shapeOf(image, from);
  function along(start: number, end: number, roomStart: number, roomEnd: number, move: number, step: number, distance: number): number {
    if (!step) return move;
    const spare = roomEnd - roomStart - (end - start);
    const home = -move * step;
    const first = roomStart + Math.min(0, spare) - start;
    const last = roomStart + Math.max(0, spare) - start;
    const kept = Math.min(fillsFrame(image) ? last : Math.max(last, home), Math.max(fillsFrame(image) ? first : Math.min(first, home), distance));
    return distance !== 0 && Math.abs(kept - home) < SNAP ? 0 : toMove(move + kept / step);
  }
  return (dx, dy) => ({
    size: from.size,
    x: along(full.left, full.right, room.left, room.right, from.x, unit.x, dx),
    y: along(full.top, full.bottom, room.top, room.bottom, from.y, unit.y, dy),
  });
}

/** A new size may leave a gap in the frame of a picture that was moved. */
export const settled = (image: HTMLImageElement, place: PicturePlacement): PicturePlacement =>
  fillsFrame(image) && image.naturalWidth && (place.x !== 0 || place.y !== 0) ? takePicture(image, place)(0, 0) : place;

export interface PictureHandles {
  /** Put the box around this picture; null hides it. */
  place: (image: HTMLImageElement | null, place: PicturePlacement) => void;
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
  let current: { image: HTMLImageElement; place: PicturePlacement } | null = null;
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
      const { anchor } = shapeOf(current.image, current.place);
      drag = { size: current.place.size, next: current.place.size, anchor, distance: Math.max(1, distanceTo(event, anchor)) };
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
    place(image, place) {
      current = image && { image, place };
      box.style.display = image ? "block" : "none";
      if (!image) return;
      const { seen, side } = shapeOf(image, place);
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
