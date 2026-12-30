import type { FormField } from "@/lib/engine/types";
import { isEmptyValue, type FormValues } from "@/lib/forms/claude-request";

/** Where a proposal's value comes from, shown next to it on the Edit page. */
export type ValueOrigin = "source" | "ai" | "person" | "nobody";

/** Saved with a proposal's values: the fields a person changed by hand. */
export const EDITED_KEY = "_edited";

export function editedKeys(values: FormValues): string[] {
  const saved = values[EDITED_KEY];
  return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === "string") : [];
}

/** `fromSource` is what the record holds now, null while it is not known. */
export function valueOrigin(field: FormField, values: FormValues, fromSource: FormValues | null): ValueOrigin | null {
  const value = values[field.key];
  if (isEmptyValue(value)) return "nobody";
  if (fromSource && JSON.stringify(fromSource[field.key]) === JSON.stringify(value)) return "source";
  if (editedKeys(values).includes(field.key)) return "person";
  if (!fromSource) return null;
  if (field.instructions) return "ai";
  // Not typed here, yet different: the record changed since the proposal was made.
  return isEmptyValue(fromSource[field.key]) ? "person" : "source";
}
