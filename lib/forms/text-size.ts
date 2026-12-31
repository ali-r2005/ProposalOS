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
