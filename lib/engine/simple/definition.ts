import { z } from "zod";
import type { FormField } from "@/lib/engine/types";

/**
 * The single-file template format: one `template.yaml` holding the slides,
 * and with each slide the form fields it adds and its fixed text. A brand
 * (`shared/brands/<name>/brand.yaml`) holds what templates share: colours,
 * fonts, images and ready-made slides.
 *
 * Everything here is data: no code, so a definition written by someone who
 * isn't a developer (or by Claude for them) is safe to load. Unknown keys are
 * rejected, so a typo is reported instead of being ignored.
 */

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const name = z.string().regex(NAME, "use lowercase letters, digits and dashes");

/** Where a value sits in a source's data: `a.b.c`. Letters of any alphabet,
 *  since the names belong to the outside system. */
const SOURCE_PATH = /^[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u;

/** Names a field can't take: context keys the engine sets itself, and the
 *  Handlebars helpers, which would hide the field's value. */
const RESERVED_KEYS = ["lang", "t", "item", "items", "index", "add", "times", "limit", "if", "unless", "each", "with", "lookup", "log"];

const FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "email",
  "url",
  "select",
  "multi-select",
  "image-list",
  "record-list",
] as const;

const option = z.union([z.string().transform((value) => ({ label: value, value })), z.object({ label: z.string(), value: z.string() }).strict()]);

/** A form field that may say where its value comes from, or how Claude writes it. */
export interface SourcedField extends FormField {
  /** Path in the data of the template's `source`. */
  from?: string;
  /** Instructions for Claude, for when the value is empty. */
  claude?: string;
  /** Value a new proposal starts with. */
  default?: string | number;
}

interface FieldInput {
  key: string;
  label: string;
  type?: (typeof FIELD_TYPES)[number];
  required?: boolean;
  placeholder?: string;
  from?: string;
  claude?: string;
  default?: string | number;
  options?: Array<string | { label: string; value: string }>;
  max?: number;
  itemLabel?: string;
  itemFields?: FieldInput[];
}

const field: z.ZodType<SourcedField, z.ZodTypeDef, FieldInput> = z.lazy(() =>
  z
    .object({
      key: name.refine((key) => !RESERVED_KEYS.includes(key), "is a reserved name"),
      label: z.string().min(1),
      type: z.enum(FIELD_TYPES).default("text"),
      required: z.boolean().default(false),
      placeholder: z.string().optional(),
      from: z.string().regex(SOURCE_PATH, "write the name of a source value, for example client or custom_destination").optional(),
      /** How Claude should write this value when nobody gave it. */
      claude: z.string().min(1).optional(),
      /** Value a new proposal starts with, when the source has none. */
      default: z.union([z.string().min(1), z.number()]).optional(),
      options: z.array(option).optional(),
      max: z.number().int().positive().optional(),
      itemLabel: z.string().optional(),
      itemFields: z.array(field).optional(),
    })
    .strict()
    // `max` counts list items; on a text or number field it would block the form.
    .refine((f) => f.max === undefined || f.type.endsWith("-list") || f.type === "multi-select", "`max` only works on lists")
    .refine((f) => f.type !== "record-list" || Boolean(f.itemFields?.length), "a record-list needs `itemFields`")
    .refine((f) => !f.type.endsWith("select") || Boolean(f.options?.length), "a select needs `options`")
    .refine((f) => f.default === undefined || !(f.type.endsWith("-list") || f.type === "multi-select"), "`default` doesn't work on lists")
    .refine((f) => !f.itemFields?.some((item: SourcedField) => item.from || item.claude || item.default !== undefined), "`from`, `claude` and `default` go on the list itself, not on its `itemFields`")
);

/** One text for every language, or one per language code. */
const localized = z.union([z.string(), z.record(z.string())]);

const slideBody = {
  /** The form step this slide adds. */
  form: z
    .object({ title: z.string().optional(), description: z.string().optional(), fields: z.array(field).min(1) })
    .strict()
    .optional(),
  /** Fixed text, read on this slide as `{{t.<key>}}`. */
  text: z.record(localized).optional(),
  /** One slide per item of this list field; the slide reads `{{item.<key>}}`. */
  repeat: name.optional(),
  /** Leave the slide out when this field is empty. */
  when: name.optional(),
  /** Default presenter note. */
  note: localized.optional(),
  html: z.string().min(1),
};

const slide = z.object({ id: name, ...slideBody }).strict();
const brandSlide = z.object(slideBody).strict();
/** A ready-made slide taken from the brand. */
const slideReference = z.object({ use: name, when: name.optional() }).strict();

/** A colour or a gradient. Goes into a stylesheet, so nothing that could end
 *  the line (; } <) or load a file gets through. */
const colour = z
  .string()
  .max(300)
  .regex(
    /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|rgba|hsl|hsla|oklch|linear-gradient|radial-gradient)\([#a-z0-9%.,()\/ -]+\))$/i,
    'write a colour such as "#1f1a6e", "rgb(…)" or "linear-gradient(…)", always in quotes (YAML drops what follows a #)'
  );
const fontName = z.string().regex(/^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/, "write the name of a Google font, for example Playfair Display");

/** A font among the brand's assets. */
const fontFile = z.string().regex(/^assets\/[\w/-]+\.(ttf|otf|woff2?)$/, "write a font file of the brand, for example assets/fonts/name.ttf");

/** A brand written in the template itself: `colors.primary` is read as
 *  `var(--color-primary)`, the fonts as `var(--font-heading)` and `var(--font-body)`. */
const ownBrand = z
  .object({
    name: z.string().optional(),
    colors: z.record(name, colour).refine((colors) => Object.keys(colors).length > 0, "needs at least one colour"),
    fonts: z.object({ heading: fontName, body: fontName }).strict(),
  })
  .strict();

export const templateDefinition = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    /** Content languages, default first. */
    languages: z.array(z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, "use a language code such as fr or en")).min(1),
    /** A folder of shared/brands, or the brand itself. */
    brand: z.union([name, ownBrand]),
    /** The shared source the fields' `from` lines read. */
    source: name.optional(),
    /** Instructions for Claude when it fills this template. */
    guide: z.string().optional(),
    /** Example form values, shown by the preview. */
    sample: z.record(z.unknown()).default({}),
    slides: z.array(z.unknown()).min(1),
  })
  .strict();

export const brandDefinition = z
  .object({
    name: z.string().min(1),
    /** Stylesheet URLs to load the fonts from. */
    fontUrls: z.array(z.string().url()).default([]),
    /** Font files of the brand itself, for fonts no service has. */
    fontFiles: z.array(z.object({ family: fontName, file: fontFile, weight: z.number().int().min(100).max(900).default(400) }).strict()).default([]),
    /** CSS variables, without the leading dashes. */
    tokens: z.record(z.string()),
    slides: z.record(brandSlide).default({}),
  })
  .strict();

export type SlideDefinition = z.infer<typeof slide>;
export type TemplateDefinition = Omit<z.infer<typeof templateDefinition>, "slides"> & { slides: SlideDefinition[] };
export type BrandDefinition = z.infer<typeof brandDefinition>;

function problems(where: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => `${[where, ...issue.path].filter((part) => part !== "").join(" → ")}: ${issue.message}`);
}

function fail(file: string, issues: string[]): never {
  throw new Error(`${file} has ${issues.length} problem(s):\n${issues.map((issue) => `- ${issue}`).join("\n")}`);
}

/** A brand written in the template, as the same thing a brand folder gives. */
export function parseOwnBrand(raw: unknown): BrandDefinition {
  const result = ownBrand.safeParse(raw);
  if (!result.success) fail("template.yaml", problems("brand", result.error));
  const { name: label, colors, fonts } = result.data;
  return {
    name: label ?? "Own brand",
    fontUrls: [...new Set([fonts.heading, fonts.body])].map(googleFontUrl),
    fontFiles: [],
    tokens: {
      ...Object.fromEntries(Object.entries(colors).map(([key, value]) => [`color-${key}`, value])),
      "font-heading": `'${fonts.heading}', sans-serif`,
      "font-body": `'${fonts.body}', sans-serif`,
    },
    slides: {},
  };
}

/** Google's first font address: unlike the newer one, it accepts a font that
 *  doesn't have all these weights. */
function googleFontUrl(font: string): string {
  return `https://fonts.googleapis.com/css?family=${font.replace(/ /g, "+")}:400,500,600,700,800&display=swap`;
}

export function parseBrand(raw: unknown): BrandDefinition {
  const result = brandDefinition.safeParse(raw);
  if (!result.success) fail("brand.yaml", problems("", result.error));
  return result.data;
}

/**
 * Validate a template and swap each `use:` for the brand's slide. Every
 * problem is reported at once, each naming its slide, so they can be fixed in
 * one go.
 */
export function parseTemplate(raw: unknown, brand: BrandDefinition): TemplateDefinition {
  const result = templateDefinition.safeParse(raw);
  if (!result.success) fail("template.yaml", problems("", result.error));

  const issues: string[] = [];
  const slides: SlideDefinition[] = [];
  result.data.slides.forEach((entry, index) => {
    const isReference = entry !== null && typeof entry === "object" && "use" in entry;
    if (isReference) {
      const reference = slideReference.safeParse(entry);
      if (!reference.success) return issues.push(...problems(`slide ${index + 1}`, reference.error));
      const shared = brand.slides[reference.data.use];
      if (!shared) return issues.push(`slide ${index + 1}: the brand has no slide "${reference.data.use}" (it has: ${Object.keys(brand.slides).join(", ") || "none"})`);
      return slides.push({ id: reference.data.use, ...shared, ...(reference.data.when ? { when: reference.data.when } : {}) });
    }
    const id = (entry as { id?: unknown } | null)?.id;
    const parsed = slide.safeParse(entry);
    if (!parsed.success) return issues.push(...problems(typeof id === "string" ? `slide "${id}"` : `slide ${index + 1}`, parsed.error));
    return slides.push(parsed.data);
  });

  const slideIds = new Set<string>();
  const fields = new Map<string, SourcedField>();
  for (const s of slides) {
    if (slideIds.has(s.id)) issues.push(`slide "${s.id}" appears twice`);
    slideIds.add(s.id);
    for (const f of s.form?.fields ?? []) {
      if (fields.has(f.key)) issues.push(`slide "${s.id}": the field "${f.key}" is already asked on another slide (just use {{${f.key}}} here)`);
      if (f.from && !result.data.source) issues.push(`slide "${s.id}": the field "${f.key}" has \`from\`, so the template needs a \`source\` (for example crm-deal)`);
      if (f.default !== undefined && !result.data.source) issues.push(`slide "${s.id}": the field "${f.key}" has a \`default\`, so the template needs a \`source\` (for example crm-deal)`);
      fields.set(f.key, f);
    }
  }
  const defaultLanguage = result.data.languages[0];
  for (const s of slides) {
    if (s.repeat && !fields.get(s.repeat)?.type.endsWith("-list")) issues.push(`slide "${s.id}": \`repeat\` needs a list field, and "${s.repeat}" isn't one`);
    if (s.repeat && s.when) issues.push(`slide "${s.id}": \`repeat\` already leaves the slide out when the list is empty, remove \`when\``);
    if (s.when && !fields.has(s.when)) issues.push(`slide "${s.id}": \`when\` names an unknown field "${s.when}"`);
    for (const [key, text] of Object.entries(s.text ?? {})) {
      if (typeof text !== "string" && !(defaultLanguage in text)) issues.push(`slide "${s.id}": the text "${key}" is missing in "${defaultLanguage}"`);
    }
  }
  if (issues.length) fail("template.yaml", issues);
  return { ...result.data, slides };
}
