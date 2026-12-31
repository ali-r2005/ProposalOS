/** Saved with a proposal's values: the size of the slide texts a person resized,
 *  by `data-edit` path (lib/engine/simple/slide-text.ts), 1 being the design's. */
export const SIZES_KEY = "_sizes";

/** Far enough to fit a long text or stress a short one, not to break a design. */
export const MIN_SIZE = 0.7;
export const MAX_SIZE = 1.3;
export const SIZE_STEP = 0.1;

export function sizeOf(values: Record<string, unknown> | undefined, mark: string): number {
  const size = (values?.[SIZES_KEY] as Record<string, unknown> | undefined)?.[mark];
  return typeof size === "number" && Number.isFinite(size) ? Math.min(MAX_SIZE, Math.max(MIN_SIZE, size)) : 1;
}
