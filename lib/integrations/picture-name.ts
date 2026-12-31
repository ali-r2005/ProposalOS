/** Marks the files uploaded for slides among all those of the connected app. */
export const PICTURE_PREFIX = "reco-";

/** Any name as it is written in a file name: "Équipe été" → "equipe-ete". */
export function pictureSlug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

/** `unique`: letters and digits, so that the name can't clash or be guessed. */
export function pictureFileName(original: string, unique: string, extension: string): string {
  return `${PICTURE_PREFIX}${pictureSlug(original.replace(/\.[^.]*$/, "")) || "image"}-${unique}.${extension}`;
}

/** The name to show: "reco-equipe-ete-4cc7869b05.webp" → "equipe ete". */
export function pictureLabel(fileName: string): string {
  return fileName
    .replace(/\.[^.]*$/, "")
    .replace(new RegExp(`^${PICTURE_PREFIX}`), "")
    .replace(/-[0-9a-f]{10}$/, "")
    .replace(/-/g, " ");
}
