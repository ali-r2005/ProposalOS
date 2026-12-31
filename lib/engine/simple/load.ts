import { promises as fs } from "fs";
import path from "path";
import type { FormGroup, I18nDictionary, InlineTemplate, LoadedTemplate } from "@/lib/engine/types";
import { parseYaml } from "@/lib/utils/yaml-parser";
import { parseBrand, parseOwnBrand, parseTemplate, type BrandDefinition, type SlideDefinition, type TemplateDefinition } from "./definition";
import { PREFILL_PLUGIN } from "./prefill";

/** The one file of a single-file template. */
export const DEFINITION_FILE = "template.yaml";

/** Brands and data sources used by several templates, next to them on disk. */
export const SHARED_DIR = "shared";

function stepTitle(slide: SlideDefinition): string {
  return slide.form?.title ?? slide.id.charAt(0).toUpperCase() + slide.id.slice(1).replace(/-/g, " ");
}

function formSteps(slides: SlideDefinition[]): FormGroup[] {
  return slides.flatMap((slide) =>
    slide.form
      ? [{ id: slide.id, title: stepTitle(slide), description: slide.form.description, fields: slide.form.fields.map(({ from: _from, default: _default, claude, ...field }) => (claude ? { ...field, instructions: claude } : field)) }]
      : []
  );
}

/** Which source value fills which field, gathered from the fields' `from`. */
function prefill(definition: TemplateDefinition): InlineTemplate["prefill"] {
  if (!definition.source) return undefined;
  const fields = definition.slides.flatMap((slide) => slide.form?.fields ?? []);
  return {
    source: definition.source,
    values: Object.fromEntries(fields.flatMap((field) => (field.from ? [[field.key, field.from]] : []))),
    defaults: Object.fromEntries(fields.flatMap((field) => (field.default === undefined ? [] : [[field.key, field.default]]))),
  };
}

/** Each slide's text as `{ <slide id>: { <key>: text } }`, per language. */
function dictionaries(definition: TemplateDefinition): Record<string, I18nDictionary> {
  const result: Record<string, I18nDictionary> = {};
  for (const lang of definition.languages) {
    const dictionary: I18nDictionary = {};
    for (const slide of definition.slides) {
      const texts = Object.entries(slide.text ?? {}).flatMap(([key, text]) => {
        const value = typeof text === "string" ? text : text[lang];
        return value === undefined ? [] : [[key, value] as const];
      });
      dictionary[slide.id] = Object.fromEntries(texts);
    }
    result[lang] = dictionary;
  }
  return result;
}

function tokensCss(brand: BrandDefinition): string {
  const imports = brand.fontUrls.map((url) => `@import url("${url}");`);
  const fonts = brand.fontFiles.map(
    ({ family, file, weight }) => `@font-face { font-family: "${family}"; src: url("${file}"); font-weight: ${weight}; font-display: block; }`
  );
  const variables = Object.entries(brand.tokens).map(([token, value]) => `  --${token}: ${value};`);
  return [...imports, ...fonts, ":root {", ...variables, "}"].join("\n");
}

/**
 * Turn a parsed definition into the same LoadedTemplate a folder template
 * gives, so the rest of the engine treats both alike. `root` and `sharedDir`
 * only say where images and shared sources are.
 */
function toLoadedTemplate(
  id: string,
  root: string,
  sharedDir: string,
  definition: TemplateDefinition,
  brand: BrandDefinition
): LoadedTemplate {
  return {
    id,
    manifest: {
      id,
      name: definition.name,
      description: definition.description,
      version: "1.0.0",
      lang: definition.languages[0],
      languages: definition.languages,
      plugins: definition.source ? [PREFILL_PLUGIN] : [],
      source: definition.source,
      // Nothing is fetched or written by AI at render time, so there is no
      // hand-corrected value to protect when the form changes.
      recomputeOnEdit: true,
      canvas: { width: 1920, height: 1080, aspectRatio: "16:9" },
    },
    blueprint: {
      sections: definition.slides.map((slide) => ({
        id: slide.id,
        component: slide.id,
        source: "manual",
        expansion: slide.repeat
          ? { strategy: "repeat", collection: slide.repeat }
          : { strategy: "single", collection: slide.when },
        textScope: slide.id,
        speakerNote: slide.note,
      })),
    },
    paths: {
      root,
      formsDir: null,
      componentsDir: null,
      providersDir: path.join(sharedDir, "sources"),
      promptsDir: null,
      assetsDir: path.join(root, "assets"),
      tokensCss: null,
      i18nDir: null,
      dbDir: null,
    },
    tokensCss: tokensCss(brand),
    i18n: dictionaries(definition),
    inline: {
      components: Object.fromEntries(definition.slides.map((slide) => [slide.id, slide.html])),
      forms: formSteps(definition.slides),
      prefill: prefill(definition),
      guide: definition.guide,
      sample: definition.sample,
      brandAssetsDir: typeof definition.brand === "string" ? path.join(sharedDir, "brands", definition.brand, "assets") : undefined,
      brandFontUrls: typeof definition.brand === "string" ? [] : brand.fontUrls,
    },
  };
}

async function readYaml(file: string): Promise<unknown> {
  const source = await fs.readFile(file, "utf-8");
  try {
    return parseYaml(source);
  } catch (error) {
    throw new Error(`${path.basename(file)} is not valid YAML: ${(error as Error).message}`);
  }
}

export async function loadBrand(sharedDir: string, name: string): Promise<BrandDefinition> {
  let raw: unknown;
  try {
    raw = await readYaml(path.join(sharedDir, "brands", name, "brand.yaml"));
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    throw missing ? new Error(`Unknown brand "${name}"`) : error;
  }
  return parseBrand(raw);
}

/** Load `template.yaml` and its brand. Throws an Error listing what's wrong. */
export async function loadSimpleTemplate(id: string, root: string): Promise<LoadedTemplate> {
  return buildSimpleTemplate(id, root, await readYaml(path.join(root, DEFINITION_FILE)));
}

/** The same from a definition saved in the database (`root` is where its folder
 *  would be: shared brands and sources are found from there). */
export async function loadSavedTemplate(id: string, root: string, definition: string): Promise<LoadedTemplate> {
  let raw: unknown;
  try {
    raw = parseYaml(definition);
  } catch (error) {
    throw new Error(`the template is not valid YAML: ${(error as Error).message}`);
  }
  return buildSimpleTemplate(id, root, raw);
}

async function buildSimpleTemplate(id: string, root: string, raw: unknown): Promise<LoadedTemplate> {
  const wanted = (raw as { brand?: unknown } | null)?.brand;
  const isOwn = typeof wanted === "object" && wanted !== null;
  if (!isOwn && (typeof wanted !== "string" || !/^[a-z0-9-]+$/.test(wanted))) {
    throw new Error("template.yaml needs a `brand`: its own `colors` and `fonts`, or the name of a ready-made brand");
  }

  const sharedDir = path.join(path.dirname(root), SHARED_DIR);
  const brand = isOwn ? parseOwnBrand(wanted) : await loadBrand(sharedDir, wanted as string);
  return toLoadedTemplate(id, root, sharedDir, parseTemplate(raw, brand), brand);
}
