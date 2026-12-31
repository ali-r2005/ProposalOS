import { PICTURE_SIZES, sizeOf } from "./text-size";

/** Saved with a proposal's values: how far a person moved the slide pictures, by
 *  `data-edit-img` path. Their sizes are kept with those of the texts. */
export const MOVES_KEY = "_moves";

/**
 * Where a picture is, compared with the design. `x` and `y` are shares of its own
 * box or, for one that fills its frame (`object-cover`), of the picture when it
 * just fills it. The slide can then be shown at any width.
 */
export interface PicturePlacement {
  size: number;
  x: number;
  y: number;
}

/** Enough to cross a slide with a small logo. */
const FARTHEST = 40;
const PRECISION = 10_000;

/** A move as it is kept; anything that isn't a number stays in place. */
export function toMove(value: unknown): number {
  const move = typeof value === "number" && Number.isFinite(value) ? value : 0;
  // `|| 0`: never -0.
  return Math.round(Math.min(FARTHEST, Math.max(-FARTHEST, move)) * PRECISION) / PRECISION || 0;
}

export function placementOf(values: Record<string, unknown> | undefined, mark: string): PicturePlacement {
  const move = (values?.[MOVES_KEY] as Record<string, { x?: unknown; y?: unknown } | undefined> | undefined)?.[mark];
  return { size: sizeOf(values, mark, PICTURE_SIZES), x: toMove(move?.x), y: toMove(move?.y) };
}

/** `data-picture-move` of a moved picture, null for one left in place. */
export const moveAttribute = ({ x, y }: PicturePlacement): string | null => (x === 0 && y === 0 ? null : `${x} ${y}`);

/** The attributes of a picture resized or moved; `pictureCss` says what they do. */
export function placementAttributes(place: PicturePlacement): string {
  const move = moveAttribute(place);
  return (place.size === 1 ? "" : `data-picture-size="${place.size}" `) + (move === null ? "" : `data-picture-move="${move}" `);
}

const PLACED = ":is([data-picture-size], [data-picture-move])";

/**
 * The styles behind `placementAttributes`, for the values used in `html`. The
 * Edit page sets the same variables for others.
 *
 * A picture grows and shrinks from the side it is aligned to. One that fills its
 * frame does it inside the frame: bigger never covers what is around, smaller
 * shows again what the frame cut.
 */
export function pictureCss(html: string): string {
  const used = (pattern: RegExp) => [...new Set([...html.matchAll(pattern)].map(([, value]) => value))];
  const side = (axis: "x" | "y", value: 0 | 1, name: string, across: string[]) =>
    `${[name, ...across.map((other) => (axis === "x" ? `${name}-${other}` : `${other}-${name}`))].map((position) => `.object-${position}`).join(", ")} { --picture-${axis}: ${value}; }`;
  const [x, y] = ["var(--picture-x, 0.5)", "var(--picture-y, 0.5)"];
  const size = "var(--picture-size, 1)";
  const cut = (share: string, move: string) => `calc((100% - 100% / ${size}) * ${share} ${move} / ${size})`;
  const [dx, dy] = ["100% * var(--picture-dx, 0)", "100% * var(--picture-dy, 0)"];
  return [
    side("x", 0, "left", ["top", "bottom"]),
    side("x", 1, "right", ["top", "bottom"]),
    side("y", 0, "top", ["left", "right"]),
    side("y", 1, "bottom", ["left", "right"]),
    ...used(/ data-picture-size="([\d.]+)"/g).map((value) => `[data-picture-size="${value}"] { --picture-size: ${value}; }`),
    ...used(/ data-picture-move="(-?[\d.]+ -?[\d.]+)"/g).map((value) => {
      const [left, top] = value.split(" ");
      return `[data-picture-move="${value}"] { --picture-dx: ${left}; --picture-dy: ${top}; }`;
    }),
    `${PLACED} { translate: calc(${dx}) calc(${dy}); scale: ${size}; transform-origin: calc(100% * ${x}) calc(100% * ${y}); }`,
    `.object-cover${PLACED} { translate: none; scale: none; object-view-box: inset(${cut(y, `- ${dy}`)} ${cut(`(1 - ${x})`, `+ ${dx}`)} ${cut(`(1 - ${y})`, `+ ${dy}`)} ${cut(x, `- ${dx}`)}); }`,
  ].join("\n");
}

/**
 * For the browsers without `object-view-box` (Safari, Firefox): draws the
 * pictures that fill their frame as a background, at the same place. The Edit
 * page calls `placePictures` after a change.
 */
export const PICTURE_SCRIPT = `
(function () {
  if (window.CSS && CSS.supports('object-view-box', 'inset(1%)')) return;
  function place(image) {
    var isPlaced = image.dataset.pictureSize || image.dataset.pictureMove;
    if (!isPlaced && !image.dataset.picturePosition) return;
    ['object-fit', 'object-position', 'background'].forEach(function (name) { image.style.removeProperty(name); });
    delete image.dataset.picturePosition;
    var frameW = image.offsetWidth, frameH = image.offsetHeight;
    if (!isPlaced || !image.naturalWidth || !frameW || !frameH) return;
    var style = getComputedStyle(image);
    function number(name, otherwise) {
      var value = parseFloat(style.getPropertyValue(name));
      return isFinite(value) ? value : otherwise;
    }
    var position = style.objectPosition;
    var shares = position.split(' ').map(function (part) { return part.slice(-1) === '%' ? parseFloat(part) / 100 : 0.5; });
    var fill = Math.max(frameW / image.naturalWidth, frameH / image.naturalHeight);
    var size = number('--picture-size', 1);
    function start(frame, natural, share, side, move) {
      var full = natural * fill;
      return (frame - full) * share + full * (1 - size) * side + full * move;
    }
    var left = start(frameW, image.naturalWidth, shares[0], number('--picture-x', 0.5), number('--picture-dx', 0));
    var top = start(frameH, image.naturalHeight, shares[1], number('--picture-y', 0.5), number('--picture-dy', 0));
    image.dataset.picturePosition = position;
    image.style.background = 'url(' + JSON.stringify(image.currentSrc || image.src) + ') ' + left + 'px ' + top + 'px / ' +
      image.naturalWidth * fill * size + 'px ' + image.naturalHeight * fill * size + 'px no-repeat';
    image.style.objectFit = 'none';
    image.style.objectPosition = '-99999px 0';
  }
  function pictures() { return [].slice.call(document.querySelectorAll('img.object-cover')); }
  window.placePictures = function () { pictures().forEach(place); };
  document.addEventListener('load', function (event) { if (event.target.matches && event.target.matches('img.object-cover')) place(event.target); }, true);
  // Also when the styles arrive, which give the pictures their size.
  if (window.ResizeObserver) {
    var watch = new ResizeObserver(function (entries) { entries.forEach(function (entry) { place(entry.target); }); });
    pictures().forEach(function (image) { watch.observe(image); });
  } else window.placePictures();
})();
`;
