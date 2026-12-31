import { FOLDER_TEMPLATES_HIDDEN } from "@/lib/features";
import { promises as fs } from "fs";
import path from "path";
import type { LoadedTemplate, TemplateManifest, TemplatePaths } from "@/lib/engine/types";
import { parseBlueprint } from "./blueprint-parser";
import { loadDictionaries, templateLanguages } from "@/lib/engine/i18n/language";
import { DEFINITION_FILE, loadSavedTemplate, loadSimpleTemplate } from "@/lib/engine/simple/load";
import { latestDefinition, latestDefinitions } from "@/lib/template-store";
import { EngineError, devLog, devWarn } from "@/lib/utils/error-handler";

/** Root directory that holds all templates. Never hardcode a template id. */
export function templatesRoot(): string {
  return path.join(process.cwd(), "templates");
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

/** Return the first candidate directory that exists, else null. */
async function firstDir(root: string, candidates: string[]): Promise<string | null> {
  for (const name of candidates) {
    const p = path.join(root, name);
    if (await exists(p)) return p;
  }
  return null;
}

async function firstFile(root: string, candidates: string[]): Promise<string | null> {
  for (const name of candidates) {
    const p = path.join(root, name);
    if (await exists(p)) return p;
  }
  return null;
}

/**
 * Discover the well-known sub-directories of a template. The names are
 * tolerated in a couple of spellings so the engine stays agnostic to a
 * template's exact on-disk layout (e.g. `forms/` vs `form/`).
 */
async function discoverPaths(root: string): Promise<TemplatePaths> {
  return {
    root,
    formsDir: await firstDir(root, ["forms", "form"]),
    componentsDir: await firstDir(root, ["components"]),
    providersDir: await firstDir(root, ["providers"]),
    promptsDir: await firstDir(root, ["prompts", "propmts"]),
    assetsDir: await firstDir(root, ["assets"]),
    tokensCss: await firstFile(root, ["tokens.css"]),
    dbDir: await firstDir(root, ["db"]),
    i18nDir: await firstDir(root, ["i18n"]),
  };
}

/** Read + parse a template from disk. Cached per-process. */
const cache = new Map<string, LoadedTemplate>();

export async function loadTemplate(templateId: string): Promise<LoadedTemplate> {
  if (!templateId || templateId.includes("..") || templateId.includes("/")) {
    throw new EngineError(`Invalid template id: "${templateId}"`, 400);
  }

  const cached = cache.get(templateId);
  if (cached && process.env.NODE_ENV === "production") return cached;

  const root = path.join(templatesRoot(), templateId);
  if (!(await exists(root))) {
    // Not in the repo: maybe one saved in the database. Never cached, since
    // another server process can save a new version at any time.
    const saved = await latestDefinition(templateId);
    if (!saved) throw new EngineError(`Template not found: "${templateId}"`, 404);
    try {
      return await loadSavedTemplate(templateId, root, saved.definition);
    } catch (error) {
      throw new EngineError(`Template "${templateId}": ${(error as Error).message}`, 500);
    }
  }

  if (await exists(path.join(root, DEFINITION_FILE))) {
    let simple: LoadedTemplate;
    try {
      simple = await loadSimpleTemplate(templateId, root);
    } catch (error) {
      throw new EngineError(`Template "${templateId}": ${(error as Error).message}`, 500);
    }
    cache.set(templateId, simple);
    return simple;
  }

  const manifestPath = path.join(root, "manifest.json");
  if (!(await exists(manifestPath))) {
    throw new EngineError(`Template "${templateId}" is missing manifest.json`, 500);
  }
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf-8")) as TemplateManifest;

  const blueprintPath = path.join(root, "blueprint.yaml");
  if (!(await exists(blueprintPath))) {
    throw new EngineError(`Template "${templateId}" is missing blueprint.yaml`, 500);
  }
  const blueprint = parseBlueprint(await fs.readFile(blueprintPath, "utf-8"));

  const paths = await discoverPaths(root);
  const tokensCss = paths.tokensCss ? await fs.readFile(paths.tokensCss, "utf-8") : "";

  let i18n: LoadedTemplate["i18n"];
  try {
    i18n = await loadDictionaries(paths.i18nDir, templateLanguages(manifest));
  } catch (error) {
    throw new EngineError(`Template "${templateId}": ${(error as Error).message}`, 500);
  }

  const template: LoadedTemplate = {
    id: templateId,
    manifest,
    blueprint,
    paths,
    tokensCss,
    i18n,
  };

  cache.set(templateId, template);
  devLog(`Loaded template "${templateId}" (${blueprint.sections.length} sections)`);
  return template;
}

/** List every template: a directory with a manifest.json or a template.yaml,
 *  then the ones saved in the database. Those marked `hidden` are for naming
 *  existing proposals only. */
export async function listTemplates(): Promise<TemplateManifest[]> {
  const root = templatesRoot();
  if (!(await exists(root))) return [];

  const entries = await fs.readdir(root, { withFileTypes: true });
  const manifests: TemplateManifest[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (await exists(path.join(root, entry.name, DEFINITION_FILE))) {
      try {
        manifests.push((await loadTemplate(entry.name)).manifest);
      } catch (error) {
        devWarn(`Skipping template "${entry.name}":`, (error as Error).message);
      }
      continue;
    }
    const manifestPath = path.join(root, entry.name, "manifest.json");
    if (!(await exists(manifestPath))) continue;
    try {
      const manifest = JSON.parse(await fs.readFile(manifestPath, "utf-8")) as TemplateManifest;
      manifests.push({ ...manifest, id: manifest.id ?? entry.name, hidden: FOLDER_TEMPLATES_HIDDEN });
    } catch {
      // Skip templates with an unreadable manifest.
    }
  }
  return [...manifests, ...(await listSavedTemplates(root, entries.map((entry) => entry.name)))];
}

/** Templates saved in the database; a folder of the same name comes first. */
async function listSavedTemplates(root: string, folders: string[]): Promise<TemplateManifest[]> {
  let saved: Awaited<ReturnType<typeof latestDefinitions>>;
  try {
    saved = await latestDefinitions();
  } catch (error) {
    // The repo's templates stay usable without them.
    devWarn("Saved templates can't be listed:", (error as Error).message);
    return [];
  }
  const manifests: TemplateManifest[] = [];
  for (const { templateId, definition } of saved) {
    if (folders.includes(templateId)) continue;
    try {
      manifests.push((await loadSavedTemplate(templateId, path.join(root, templateId), definition)).manifest);
    } catch (error) {
      devWarn(`Skipping template "${templateId}":`, (error as Error).message);
    }
  }
  return manifests;
}
