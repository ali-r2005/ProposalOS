import { promises as fs } from "fs";
import path from "path";
import type { LoadedTemplate } from "@/lib/engine/types";
import { forgetTemplate, templatesRoot } from "@/lib/engine/core/template-loader";
import { loadProvider } from "@/lib/providers/provider-loader";
import { parseYaml } from "@/lib/utils/yaml-parser";
import { EngineError } from "@/lib/utils/error-handler";
import { checkSimpleTemplate } from "./check";
import { buildSimpleTemplate, DEFINITION_FILE, loadBrand, SHARED_DIR } from "./load";

/**
 * Creating and changing single-file templates from outside the repo (the
 * connector's template tools). A template is saved only when it loads and
 * passes every check, so a broken one never reaches the team.
 */

const TEMPLATE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_LENGTH = 400_000;
const ASSET = /\bassets\/([\w./-]+)/g;

/** Templates are files, and a serverless deployment can't write files. */
export function canSaveTemplates(): boolean {
  return !process.env.VERCEL;
}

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
  const available = new Set([...(await files(path.join(template.paths.root, "assets"))), ...(await files(inline.brandAssetsDir))]);
  return Object.entries(inline.components).flatMap(([slide, html]) =>
    [...new Set([...html.matchAll(ASSET)].map((match) => match[1]))]
      .filter((file) => !available.has(file))
      .map((file) => `slide "${slide}": there is no picture "assets/${file}"`)
  );
}

export type SaveResult = { saved: true; template: LoadedTemplate; replaced: boolean } | { saved: false; problems: string[] };

/** Check a definition and, when nothing is wrong, save it as `<id>/template.yaml`. */
export async function saveTemplate(id: string, definition: string, replace: boolean): Promise<SaveResult> {
  if (!canSaveTemplates()) throw new EngineError("Templates can't be saved on this server yet", 501);
  if (!TEMPLATE_ID.test(id) || id === SHARED_DIR) {
    return { saved: false, problems: [`"${id}" can't be a template id: use lowercase letters, digits and dashes`] };
  }
  if (definition.length > MAX_LENGTH) return { saved: false, problems: ["the template is too long"] };

  const root = path.join(templatesRoot(), id);
  const file = path.join(root, DEFINITION_FILE);
  const replaced = await exists(root);
  if (replaced && !(await exists(file))) {
    return { saved: false, problems: [`"${id}" is a template made by a developer and can't be changed here: choose another id`] };
  }
  if (replaced && !replace) {
    return { saved: false, problems: [`a template "${id}" already exists: choose another id, or pass replace: true if the person wants to change that one`] };
  }

  let template: LoadedTemplate;
  try {
    template = await buildSimpleTemplate(id, root, parseYaml(definition));
  } catch (error) {
    return { saved: false, problems: [(error as Error).message] };
  }
  const problems = [
    ...checkSimpleTemplate(template),
    ...(await missingPictures(template)),
    ...(await unknownSourceNames(template)),
  ];
  if (problems.length) return { saved: false, problems };

  await fs.mkdir(root, { recursive: true });
  // Written aside then moved, so a reader never sees half a file.
  const temporary = `${file}.new`;
  await fs.writeFile(temporary, definition, "utf-8");
  await fs.rename(temporary, file);
  forgetTemplate(id);
  return { saved: true, template, replaced };
}

/** The YAML of a single-file template, to change it. */
export async function readDefinition(template: LoadedTemplate): Promise<string> {
  if (!template.inline) throw new EngineError(`"${template.id}" was made by a developer and can't be changed here`, 400);
  return fs.readFile(path.join(template.paths.root, DEFINITION_FILE), "utf-8");
}
