import type { LoadedTemplate } from "@/lib/engine/types";
import type { Plugin } from "@/lib/plugins/plugin-interface";
import { loadProvider } from "@/lib/providers/provider-loader";

/** Name of the plugin the engine builds from a template's `source` and `from` lines. */
export const PREFILL_PLUGIN = "prefill";

/** Read `a.b.c` in a source's data. */
function readPath(data: unknown, dotted: string): unknown {
  return dotted.split(".").reduce<unknown>(
    (value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined),
    data
  );
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/**
 * A source value as the field can hold it. A list field takes lists only; any
 * other field takes text, so a list of texts becomes "a, b" and a record,
 * which has no text form, is left out.
 */
function fit(value: unknown, isList: boolean): unknown {
  if (isList) return Array.isArray(value) ? value : undefined;
  if (Array.isArray(value)) return value.every((v) => ["string", "number"].includes(typeof v)) ? value.join(", ") : undefined;
  return value !== null && ["object", "function"].includes(typeof value) ? undefined : value;
}

/**
 * The plugin for a single-file template: it runs the shared source the
 * template names and copies the values its fields ask for (`from`). The code stays
 * in the source, written by a developer; the template only maps names.
 *
 * A source may return `keep`: values saved with the proposal whatever the
 * template maps (for example the id of the record it was made from).
 */
export function prefillPlugin(template: LoadedTemplate): Plugin | null {
  const prefill = template.inline?.prefill;
  if (!prefill) return null;
  const fields = (template.inline?.forms ?? []).flatMap((step) => step.fields);
  const listKeys = new Set(fields.filter((f) => f.type.endsWith("-list") || f.type === "multi-select").map((f) => f.key));
  return {
    name: PREFILL_PLUGIN,
    description: `Fills the form from the shared source "${prefill.source}".`,
    trigger: "onMount",
    async execute(context) {
      const source = await loadProvider(template, prefill.source);
      const data = await source.execute(context);
      const values: Record<string, unknown> = { ...prefill.defaults, ...(data.keep as Record<string, unknown> | undefined) };
      for (const [key, from] of Object.entries(prefill.values)) {
        const value = fit(readPath(data, from), listKeys.has(key));
        if (!isEmpty(value)) values[key] = value;
      }
      return values;
    },
  };
}
