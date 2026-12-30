import Handlebars from "handlebars";
import type { BusinessContext, FormField, LoadedTemplate } from "@/lib/engine/types";
import { markupProblems, textProblems } from "./markup";

/** A colour written by hand; brands give the colours. */
const HARDCODED_COLOUR = /(?<![&\w/])#[0-9a-f]{3,8}\b/i;

/** Blocks inside which plain names mean something else. */
const SCOPED_BLOCKS = new Set(["each", "with"]);

/** Every value a slide reads as `{{name}}`, `{{item.x}}` or `{{t.x}}`. */
function readPaths(html: string): string[][] {
  const paths: string[][] = [];
  const expression = (node: hbs.AST.Expression, scoped: boolean): void => {
    if (node.type === "PathExpression") {
      const target = node as hbs.AST.PathExpression;
      const inScope = scoped && target.depth === 0;
      if (!target.data && target.parts.length && !inScope) paths.push(target.parts.map(String));
    } else if (node.type === "SubExpression") {
      (node as hbs.AST.SubExpression).params.forEach((param) => expression(param, scoped));
    }
  };
  const walk = (program: hbs.AST.Program | undefined, scoped: boolean): void => {
    for (const node of program?.body ?? []) {
      if (node.type === "MustacheStatement") {
        const mustache = node as hbs.AST.MustacheStatement;
        if (mustache.params.length) mustache.params.forEach((param) => expression(param, scoped));
        else expression(mustache.path, scoped);
      } else if (node.type === "BlockStatement") {
        const block = node as hbs.AST.BlockStatement;
        block.params.forEach((param) => expression(param, scoped));
        walk(block.program, scoped || SCOPED_BLOCKS.has(block.path.original as string));
        walk(block.inverse, scoped);
      }
    }
  };
  walk(Handlebars.parse(html), false);
  return paths;
}

/**
 * Problems a person (or Claude) should fix before using a single-file
 * template: forbidden markup, and values a slide shows but nothing provides,
 * which would always be blank.
 */
export function checkSimpleTemplate(template: LoadedTemplate): string[] {
  const inline = template.inline;
  if (!inline) return [];
  const issues: string[] = [];
  const fields = new Map(inline.forms.flatMap((step) => step.fields).map((field) => [field.key, field]));

  for (const section of template.blueprint.sections) {
    const html = inline.components[section.component];
    const say = (issue: string) => issues.push(`slide "${section.id}": ${issue}`);
    const unknownTokens = new Set<string>();
    markupProblems(html).forEach(say);
    if (HARDCODED_COLOUR.test(html.replace(/<!--[\s\S]*?-->/g, ""))) say("contains a hardcoded colour: add it to the brand's `colors` and use var(--color-…)");
    for (const [, token] of html.matchAll(/var\(\s*--([\w-]+)\s*\)/g)) {
      if (!token.startsWith("slide-") && !template.tokensCss.includes(`  --${token}:`)) unknownTokens.add(token);
    }
    if (unknownTokens.size) say(`uses ${[...unknownTokens].map((token) => `var(--${token})`).join(", ")}, which the brand doesn't have`);
    const notes = typeof section.speakerNote === "string" ? [section.speakerNote] : Object.values(section.speakerNote ?? {});
    notes.flatMap(textProblems).forEach((issue) => say(`the presenter note ${issue}`));

    const expansion = typeof section.expansion === "object" ? section.expansion : undefined;
    const list = expansion?.strategy === "repeat" ? fields.get(expansion.collection ?? "") : undefined;
    const texts = (template.i18n[template.manifest.lang]?.[section.id] ?? {}) as Record<string, unknown>;

    let paths: string[][];
    try {
      paths = readPaths(html);
    } catch {
      continue; // A broken {{ }}, already reported.
    }
    const seen = new Set<string>();
    for (const [first, second] of paths) {
      const label = second ? `${first}.${second}` : first;
      if (seen.has(label)) continue;
      seen.add(label);
      if (first === "t") {
        if (!second || !(second in texts)) say(`shows {{${label}}}, but the slide has no such text`);
      } else if (first === "item") {
        if (!list) say(`shows {{${label}}}, but the slide has no \`repeat\``);
        else if (second && list.itemFields && !list.itemFields.some((f) => f.key === second)) say(`shows {{${label}}}, but "${list.key}" has no field "${second}"`);
      } else if (!fields.has(first) && first !== "index" && first !== "lang") {
        say(`shows {{${first}}}, but no field has that name`);
      }
    }
    for (const lang of template.manifest.languages ?? []) {
      const translated = (template.i18n[lang]?.[section.id] ?? {}) as Record<string, unknown>;
      const missing = Object.keys(texts).filter((key) => !(key in translated));
      if (missing.length) say(`not translated in "${lang}": ${missing.join(", ")}`);
    }
  }
  return issues;
}

/** A stand-in for a field nobody gave an example for: its label, or no image. */
function standIn(field: FormField): unknown {
  if (field.type === "image-list" || field.type === "multi-select") return [];
  if (field.type === "record-list") {
    return [Object.fromEntries((field.itemFields ?? []).map((item) => [item.key, standIn(item)]))];
  }
  if (field.type === "url") return "";
  if (field.type === "number") return 10;
  return field.options?.[0]?.value ?? field.placeholder ?? field.label;
}

/** Form values to preview a template with: its `sample`, completed. */
export function sampleValues(template: LoadedTemplate): BusinessContext {
  const fields = (template.inline?.forms ?? []).flatMap((step) => step.fields);
  return { ...Object.fromEntries(fields.map((field) => [field.key, standIn(field)])), ...template.inline?.sample };
}
