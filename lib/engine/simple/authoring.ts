import { promises as fs } from "fs";
import path from "path";
import type { LoadedTemplate } from "@/lib/engine/types";
import { loadTemplate, templatesRoot } from "@/lib/engine/core/template-loader";
import { loadProvider } from "@/lib/providers/provider-loader";
import { insertDefinition, latestDefinition } from "@/lib/template-store";
import { EngineError } from "@/lib/utils/error-handler";
import { http } from "@/lib/utils/http";
import { checkSimpleTemplate } from "./check";
import { DEFINITION_FILE, loadBrand, loadSavedTemplate, SHARED_DIR } from "./load";

/**
 * Creating and changing single-file templates from outside the repo (the
 * connector's template tools). A template is saved only when it loads and
 * passes every check, so a broken one never reaches the team.
 */

const TEMPLATE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ID_LENGTH = 60;
const MAX_LENGTH = 400_000;
const CHANGED_MEANWHILE = "somebody saved another version since you read it: read it again with get_template_source, make the change on that one and save";
const ASSET = /\bassets\/([\w./-]+)/g;

async function names(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries.map((entry) => entry.name).sort();
}

async function files(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
    .sort();
}

async function exists(target: string): Promise<boolean> {
  return fs.access(target).then(
    () => true,
    () => false
  );
}

/** What a new template can use: brands (colours, pictures, slides) and sources. */
export async function templateBuildingBlocks() {
  const shared = path.join(templatesRoot(), SHARED_DIR);
  const brands = await Promise.all(
    (await names(path.join(shared, "brands"))).map(async (id) => {
      const brand = await loadBrand(shared, id);
      return {
        id,
        name: brand.name,
        colours_and_fonts: Object.fromEntries(Object.entries(brand.tokens).map(([token, value]) => [`--${token}`, value])),
        pictures: (await files(path.join(shared, "brands", id, "assets"))).map((file) => `assets/${file}`),
        ready_made_slides: Object.keys(brand.slides),
        example_slide: Object.values(brand.slides).at(-1)?.html,
      };
    })
  );
  const sources = (await names(path.join(shared, "sources"))).flatMap((file) => (file.endsWith(".ts") ? [file.slice(0, -3)] : []));
  return { brands, sources };
}

/** The names a source gives, or null when it doesn't list them. */
export async function sourceFields(template: LoadedTemplate, source: string) {
  const provider = await loadProvider(template, source);
  return provider.fields ? provider.fields() : null;
}

/** `from` lines naming something the source doesn't have: always blank otherwise. */
async function unknownSourceNames(template: LoadedTemplate): Promise<string[]> {
  const prefill = template.inline?.prefill;
  if (!prefill) return [];
  let known: Set<string>;
  try {
    const fields = await sourceFields(template, prefill.source);
    if (!fields) return [];
    known = new Set(fields.map((field) => field.name));
  } catch (error) {
    if (error instanceof EngineError && error.status === 404) return [`there is no source "${prefill.source}"`];
    return [`the names used in \`from\` could not be checked: ${(error as Error).message}. Try again`];
  }
  return Object.entries(prefill.values)
    .filter(([, from]) => !known.has(from.split(".")[0]))
    .map(([key, from]) => `field "${key}": "${from}" is not a name of the source "${prefill.source}"`);
}

/** Pictures a slide uses that neither the template nor its brand has. */
async function missingPictures(template: LoadedTemplate): Promise<string[]> {
  const inline = template.inline;
  if (!inline) return [];
  const available = new Set([...(await files(path.join(template.paths.root, "assets"))), ...(inline.brandAssetsDir ? await files(inline.brandAssetsDir) : [])]);
  return Object.entries(inline.components).flatMap(([slide, html]) =>
    [...new Set([...html.matchAll(ASSET)].map((match) => match[1]))]
      .filter((file) => !available.has(file))
      .map((file) => `slide "${slide}": there is no picture "assets/${file}"`)
  );
}

/** Fonts of the template's own brand that Google Fonts doesn't have. */
async function unknownFonts(template: LoadedTemplate): Promise<string[]> {
  const results = await Promise.all(
    (template.inline?.brandFontUrls ?? []).map(async (url) => {
      const { status } = await http.get(url, { timeout: 10_000, validateStatus: () => true }).catch(() => ({ status: 0 }));
      // Only a clear "no such font" counts; Google being slow is not a mistake.
      const font = new URL(url).searchParams.get("family")?.split(":")[0];
      return status === 400 || status === 404 ? [`Google Fonts has no font "${font}": choose another one`] : [];
    })
  );
  return results.flat();
}

export type SaveResult = { saved: true; template: LoadedTemplate; version: number } | { saved: false; problems: string[] };

/**
 * Check a definition and, when nothing is wrong, save it as the template's
 * next version. Changing an existing template takes the version that was read
 * (`basedOn`), so nobody overwrites a change they haven't seen.
 */
export async function saveTemplate(
  id: string,
  definition: string,
  basedOn: number | undefined,
  author: { id: string; name: string }
): Promise<SaveResult> {
  const refuse = (...problems: string[]): SaveResult => ({ saved: false, problems });
  if (!TEMPLATE_ID.test(id) || id.length > MAX_ID_LENGTH || id === SHARED_DIR) {
    return refuse(`"${id}" can't be a template id: use up to ${MAX_ID_LENGTH} lowercase letters, digits and dashes`);
  }
  if (definition.length > MAX_LENGTH) return refuse("the template is too long");

  const root = path.join(templatesRoot(), id);
  if (await exists(root)) return refuse(`"${id}" is a template made by a developer and can't be changed here: choose another id`);

  const current = (await latestDefinition(id))?.number;
  if (current !== undefined && basedOn === undefined) {
    return refuse(`a template "${id}" already exists: choose another id. To change that one, if the person asked for it, read it with get_template_source first`);
  }
  if (current !== basedOn) return refuse(CHANGED_MEANWHILE);

  let template: LoadedTemplate;
  try {
    template = await loadSavedTemplate(id, root, definition);
  } catch (error) {
    return refuse((error as Error).message);
  }
  const problems = [
    ...checkSimpleTemplate(template),
    ...(await missingPictures(template)),
    ...(await unknownSourceNames(template)),
    ...(await unknownFonts(template)),
  ];
  if (problems.length) return refuse(...problems);

  const version = (current ?? 0) + 1;
  if (!(await insertDefinition(id, version, definition, author))) return refuse(CHANGED_MEANWHILE);
  return { saved: true, template, version };
}

export interface TemplateSource {
  definition: string;
  /** Null for a template of the repo, which can be read but not changed here. */
  version: number | null;
  /** The one to pass to saveTemplate, also when an older one was read. */
  versionInUse: number | null;
  savedBy: string | null;
  savedAt: string | null;
}

/** The YAML of a single-file template: the version in use, or an older one. */
export async function readTemplateSource(id: string, version?: number): Promise<TemplateSource> {
  const template = await loadTemplate(id);
  if (!template.inline) throw new EngineError(`"${id}" was made by a developer and can't be read here`, 400);
  if (await exists(template.paths.root)) {
    const definition = await fs.readFile(path.join(template.paths.root, DEFINITION_FILE), "utf-8");
    return { definition, version: null, versionInUse: null, savedBy: null, savedAt: null };
  }
  const [saved, inUse] = await Promise.all([latestDefinition(id, version), latestDefinition(id)]);
  if (!saved || !inUse) throw new EngineError(`"${id}" has no version ${version}`, 404);
  return { definition: saved.definition, version: saved.number, versionInUse: inUse.number, savedBy: saved.createdByName, savedAt: saved.createdAt.toISOString() };
}
