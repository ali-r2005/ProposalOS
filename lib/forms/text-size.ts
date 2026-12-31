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
export const PICTURE_SIZES: SizeLimits = { min: 0.5, max: 2 };
const STEP = 0.1;

const within = (size: number, { min, max }: SizeLimits): number => Math.round(Math.min(max, Math.max(min, size)) * 10) / 10;

export function sizeOf(values: Record<string, unknown> | undefined, mark: string, limits: SizeLimits): number {
  const size = (values?.[SIZES_KEY] as Record<string, unknown> | undefined)?.[mark];
  return typeof size === "number" && Number.isFinite(size) ? within(size, limits) : 1;
}

export const nextSize = (size: number, direction: 1 | -1, limits: SizeLimits): number => within(size + direction * STEP, limits);

/**
 * What `data-picture-size` does. A photo that fills its frame (`object-cover`)
 * is brought closer inside it, so that it never covers what is around; any other
 * picture grows from the side it is aligned to.
 */
export function pictureSizeCss(): string {
  const rules: string[] = [];
  const zooms: string[] = [];
  for (let size = PICTURE_SIZES.min; size <= PICTURE_SIZES.max; size = nextSize(size, 1, PICTURE_SIZES)) {
    if (size !== 1) rules.push(`[data-picture-size="${size}"] { scale: ${size}; }`);
    if (size > 1) {
      const cut = `inset(${(50 - 50 / size).toFixed(3)}%)`;
      rules.push(`.object-cover[data-picture-size="${size}"] { clip-path: ${cut}; }`);
      zooms.push(`.object-cover[data-picture-size="${size}"] { scale: none; clip-path: none; object-view-box: ${cut}; }`);
    }
    if (size === PICTURE_SIZES.max) break;
  }
  const sides = ["left", "right", "top", "bottom"].map((side) => `.object-${side}[data-picture-size] { transform-origin: ${side}; }`);
  // Without object-view-box (Safari, Firefox) the photo is enlarged and cut.
  return [...rules, ...sides, `@supports (object-view-box: inset(1%)) {`, ...zooms, `}`].join("\n");
}
