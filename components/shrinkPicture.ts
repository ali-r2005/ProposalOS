/** The slides are 1920 pixels wide: more would only make them slow to open. */
const MAX_SIDE = 1920;
/** A drawing (SVG) has no size of its own: enough for a sharp logo. */
const DRAWING_SIDE = 1200;
const QUALITY = 0.88;
const MAX_BYTES = 3.5 * 1024 * 1024;

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));

/**
 * The picture as it is kept: no bigger than a slide and light to load. Drawing
 * it again also leaves out what a phone hides in a photo, such as the place it
 * was taken. Returns null when the browser can't read the file.
 */
export async function shrinkPicture(file: File): Promise<Blob | null> {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const width = image.naturalWidth || DRAWING_SIDE;
    const height = image.naturalHeight || DRAWING_SIDE;
    const longest = Math.max(width, height);
    const scale = file.type === "image/svg+xml" ? DRAWING_SIDE / longest : Math.min(1, MAX_SIDE / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    // WebP keeps a logo's transparent background. A browser that can't write it
    // gives a PNG instead, which is too heavy for a photo.
    const blob = await toBlob(canvas, "image/webp");
    return blob && blob.size > MAX_BYTES ? toBlob(canvas, "image/jpeg") : blob;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(address);
  }
}
