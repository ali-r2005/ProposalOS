import type { FormField, FormGroup } from "@/lib/engine/types";

/** Saved with a proposal's values: the template's own pictures replaced for this
 *  proposal, by the address the template gives them. */
export const IMAGES_KEY = "_images";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function structureOfField(field: FormField, value: unknown): unknown {
  if (field.type === "record-list") {
    const rows = Array.isArray(value) ? value : [];
    return rows.map((row) => (field.itemFields ?? []).map((item) => structureOfField(item, isRecord(row) ? row[item.key] : undefined)));
  }
  if (field.type === "image-list") return Array.isArray(value) ? value.map(Boolean) : [];
  return field.picture ? Boolean(value) : 0;
}

/**
 * What decides which slides and pictures there are: the rows of the lists, and
 * which pictures are given. While it stays the same, a change can be shown on
 * the slides as they are; otherwise they have to be drawn again.
 */
export function slideStructure(groups: FormGroup[], values: Record<string, unknown>): string {
  return JSON.stringify(groups.flatMap((group) => group.fields.map((field) => structureOfField(field, values[field.key]))));
}

/** The same fields, saying which ones hold a picture. `keys`: dotted, without
 *  row numbers (`activities.images`). */
export function withPictureFields(fields: FormField[], keys: Set<string>, prefix = ""): FormField[] {
  return fields.map((field) => ({
    ...field,
    ...(field.type === "image-list" || keys.has(prefix + field.key) ? { picture: true } : {}),
    ...(field.itemFields ? { itemFields: withPictureFields(field.itemFields, keys, `${prefix}${field.key}.`) } : {}),
  }));
}
