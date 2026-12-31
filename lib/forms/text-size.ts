/** Saved with a proposal's values: the size of the slide texts and pictures a
 *  person resized, by `data-edit` or `data-edit-img` path
 *  (lib/engine/simple/slide-text.ts), 1 being the design's. */
export const SIZES_KEY = "_sizes";

export interface SizeLimits {
  min: number;
  max: number;
}

/** Far enough to fit a long text or stress a short one, not to break a design. */
export const TEXT_SIZES: SizeLimits = { min: 0.7, max: 1.3 };
export const PICTURE_SIZES: SizeLimits = { min: 0.1, max: 3 };
const STEP = 0.1;
/** Kept to 1%. */
const PRECISION = 100;

export const within = (size: number, { min, max }: SizeLimits): number => Math.round(Math.min(max, Math.max(min, size)) * PRECISION) / PRECISION;

export function sizeOf(values: Record<string, unknown> | undefined, mark: string, limits: SizeLimits): number {
  const size = (values?.[SIZES_KEY] as Record<string, unknown> | undefined)?.[mark];
  return typeof size === "number" && Number.isFinite(size) ? within(size, limits) : 1;
}

/** The largest size kept that isn't above `size`. */
export const atMost = (size: number, limits: SizeLimits): number => within(Math.floor(size * PRECISION + 0.01) / PRECISION, limits);

export const nextSize = (size: number, direction: 1 | -1, limits: SizeLimits): number => within(size + direction * STEP, limits);

/**
 * What `data-picture-size` does. A picture grows and shrinks from the side it is
 * aligned to. One that fills its frame (`object-cover`) does it inside the frame:
 * bigger never covers what is around, smaller shows again what the frame cut.
 * `sizes`: those the slides use. The Edit page sets `--picture-size` for others.
 */
export function pictureSizeCss(sizes: number[]): string {
  const side = (axis: "x" | "y", value: 0 | 1, name: string, across: string[]) =>
    `${[name, ...across.map((other) => (axis === "x" ? `${name}-${other}` : `${other}-${name}`))].map((position) => `.object-${position}`).join(", ")} { --picture-${axis}: ${value}; }`;
  const cut = (share: string) => `calc((100% - 100% / var(--picture-size)) * ${share})`;
  const [x, y] = ["var(--picture-x, 0.5)", "var(--picture-y, 0.5)"];
  const inset = `inset(${cut(y)} ${cut(`(1 - ${x})`)} ${cut(`(1 - ${y})`)} ${cut(x)})`;
  return [
    side("x", 0, "left", ["top", "bottom"]),
    side("x", 1, "right", ["top", "bottom"]),
    side("y", 0, "top", ["left", "right"]),
    side("y", 1, "bottom", ["left", "right"]),
    ...sizes.map((size) => `[data-picture-size="${size}"] { --picture-size: ${size}; }`),
    `[data-picture-size] { scale: var(--picture-size); transform-origin: calc(100% * ${x}) calc(100% * ${y}); }`,
    // Without object-view-box (Safari, Firefox): enlarged and cut, or shown whole.
    `.object-cover[data-picture-size] { clip-path: ${inset}; }`,
    ...sizes
      .filter((size) => size < 1)
      .map((size) => `.object-cover[data-picture-size="${size}"] { scale: none; clip-path: none; object-fit: contain; }`),
    `@supports (object-view-box: inset(1%)) { .object-cover[data-picture-size] { scale: none; clip-path: none; object-fit: cover; object-view-box: ${inset}; } }`,
  ].join("\n");
}
