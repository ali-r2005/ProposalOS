import Handlebars from "handlebars";
import { boldHtml } from "@/lib/engine/renderer/handlebars-engine";
import type { BusinessContext, FormField, LoadedTemplate } from "@/lib/engine/types";
import { MOVES_KEY, placementAttributes, placementOf } from "@/lib/forms/picture-place";
import { SIZES_KEY, sizeOf, TEXT_SIZES } from "@/lib/forms/text-size";
import { IMAGES_KEY } from "@/lib/forms/slide-pictures";
import { dictionaryFor, I18N_KEY, LANG_KEY } from "@/lib/engine/i18n/language";

/**
 * The texts of a single-file template's slides, made editable.
 *
 * For the Edit page, every piece of text a slide shows is wrapped in a
 * `<span data-edit="…">` naming where it is saved. This is done on the parsed
 * slide, for any template: its author has nothing to add. The slides saved with
 * a proposal and shown to a client never carry these marks.
 *
 * `data-edit` is a path in the proposal's values (`programme/0/morning`). Text
 * that belongs to the template (titles, labels) has no value: a changed one is
 * kept for this proposal only, under `_texts/<language>/<slide>/<text>`.
 *
 * A resized text has its size under `_sizes`, by the same path.
 *
 * Pictures are marked too, with `data-edit-img`: the path of their value, or
 * `_images/<address>` for a picture of the template, replaced for this proposal
 * wherever it appears.
 *
 * Any text can hold `**bold**` words, whether or not its template planned for it.
 */
export const TEXTS_KEY = "_texts";

/** Text written straight in the HTML is known by its original wording. */
const LITERAL = "~";
const MIN_LITERAL = 2;
/** Values a person writes freely. In the others (a number, a choice) bold marks
 *  would change what the value is. */
const FREE_TEXT = new Set(["text", "textarea"]);
const PICTURE_TYPES = new Set(["url", "text", "image-list"]);
/** A `src` in literal HTML, up to its closing quote or the end. */
const SRC = /(\s)src\s*=\s*(["'])((?:(?!\2)[^])*)(\2?)/gi;

/** Where a name leads: a path in the values, one piece of a split text, the
 *  slide itself, or nowhere a person could edit. */
type Target = { path: string[] } | { path: string[]; split: "paragraphs" | "words"; part: string } | "slide" | null;

interface Scope {
  /** What `this` is, innermost last. */
  contexts: Target[];
  /** Loops around, to write `@index` of an outer one. */
  loops: number;
  /** Set where the slide shows something else, as this picture is missing. */
  missing?: string;
}

/** The part of the slide's own data that decides what a name means. */
interface SlideInfo {
  slide: string;
  lang: string;
  repeat?: string;
  fields: Map<string, FormField>;
}

const encode = (segment: string): string => encodeURIComponent(segment).replace(/'/g, "%27");
const decode = (segment: string): string => decodeURIComponent(segment);
/** ` style="font-size: …"` for a resized text; its path comes in pieces, because
 *  of the loop indexes. Put on the slides by the engine, not by templates. */
Handlebars.registerHelper("textSize", (...args: unknown[]) => {
  const { data } = args.pop() as Handlebars.HelperOptions;
  const size = sizeOf(data?.root as Record<string, unknown> | undefined, args.join(""), TEXT_SIZES);
  return size === 1 ? "" : new Handlebars.SafeString(` style="font-size: ${size}em"`);
});
/** The same for a picture; the document's styles say what each size does. */
Handlebars.registerHelper("picturePlace", (...args: unknown[]) => {
  const { data } = args.pop() as Handlebars.HelperOptions;
  return new Handlebars.SafeString(placementAttributes(placementOf(data?.root as Record<string, unknown> | undefined, args.join(""))));
});
const fragment = (source: string): hbs.AST.Statement[] => Handlebars.parse(source).body;
const isPath = (node: hbs.AST.Node): node is hbs.AST.PathExpression => node.type === "PathExpression";

/** Loop indexes are written as `{{ }}` in the path; `@` counts from where it is read. */
const indexAt = (level: number) => `\u0000${level}\u0000`;
const writePath = (text: string, loops: number): string =>
  text.replace(/\u0000(\d+)\u0000/g, (_, level) => (level === "0" ? "{{@root.index}}" : `{{@${"../".repeat(loops - Number(level))}index}}`));

/** The same path as arguments of a size helper. */
const sizeCall = (path: string, loops: number, helper = "textSize"): string =>
  `{{${helper} ${path
    .split(/(\u0000\d+\u0000)/)
    .filter(Boolean)
    .map((piece) => (piece.startsWith("\u0000") ? writePath(piece, loops).slice(2, -2) : `"${piece}"`))
    .join(" ")}}}`;

function below(target: Target, parts: string[], info: SlideInfo): Target {
  if (target === "slide") return parts.length ? fromSlide(parts, info) : null;
  if (!target || !parts.length) return target;
  return "split" in target ? null : { path: [...target.path, ...parts.map(encode)] };
}

function fromSlide([first, ...rest]: string[], info: SlideInfo): Target {
  if (first === I18N_KEY) return rest.length === 1 ? { path: [TEXTS_KEY, info.lang, info.slide, rest[0]].map(encode) } : null;
  const repeated = info.repeat ? info.fields.get(info.repeat) : undefined;
  if (repeated) {
    const row = [encode(repeated.key), indexAt(0)];
    if (first === "item") return { path: [...row, ...rest.map(encode)] };
    // A repeated slide also sees its row's values by their own name.
    if (repeated.itemFields?.some((field) => field.key === first)) return { path: [...row, ...[first, ...rest].map(encode)] };
  }
  return info.fields.has(first) ? { path: [first, ...rest].map(encode) } : null;
}

function resolve(node: hbs.AST.Expression, scope: Scope, info: SlideInfo): Target {
  if (!isPath(node)) return null;
  const parts = node.parts.map(String);
  if (node.data) return parts[0] === "root" ? below("slide", parts.slice(1), info) : null;
  return below(scope.contexts[scope.contexts.length - 1 - node.depth] ?? null, parts, info);
}

/** What `this` is inside `{{#each <list>}}`. */
function rowOf(list: hbs.AST.Expression, scope: Scope, info: SlideInfo): Target {
  const index = indexAt(scope.loops + 1);
  if (list.type === "SubExpression") {
    const { path, params } = list as hbs.AST.SubExpression;
    const helper = (path as hbs.AST.PathExpression).original;
    if (helper === "limit") return rowOf(params[0], scope, info);
    const text = helper === "splitParagraphs" || helper === "splitWords" ? resolve(params[0], scope, info) : null;
    if (!text || text === "slide" || "split" in text) return null;
    return { path: text.path, split: helper === "splitWords" ? "words" : "paragraphs", part: index };
  }
  const target = resolve(list, scope, info);
  return target && target !== "slide" && !("split" in target) ? { path: [...target.path, index] } : null;
}

/** The form field a path leads to. */
function fieldAt(path: string[], info: SlideInfo): FormField | undefined {
  let field: FormField | undefined;
  for (const segment of path.map(decode)) {
    if (/^(\d+|\u0000\d+\u0000)$/.test(segment)) continue;
    field = field ? field.itemFields?.find((candidate) => candidate.key === segment) : info.fields.get(segment);
    if (!field) return undefined;
  }
  return field;
}

/** Can the text saved at `path` hold bold words? */
function holdsBold(path: string[], info: SlideInfo): boolean {
  return path[0] === TEXTS_KEY || FREE_TEXT.has(fieldAt(path, info)?.type ?? "");
}

/** Follows the HTML just enough to know what is text (the slide's markup was
 *  checked when the template was saved). */
class Place {
  private state: "text" | "tag" | "comment" | string = "text";
  private drawings = 0;

  get isText(): boolean {
    return this.state === "text" && this.drawings === 0;
  }

  /** Cut literal HTML into texts and everything else. */
  split(html: string): Array<{ text: boolean; value: string }> {
    const pieces: Array<{ text: boolean; value: string }> = [];
    const push = (text: boolean, value: string) => {
      const last = pieces[pieces.length - 1];
      if (last?.text === text) last.value += value;
      else if (value) pieces.push({ text, value });
    };
    for (let at = 0; at < html.length; at++) {
      const char = html[at];
      if (this.state === "text") {
        if (char !== "<") {
          push(this.drawings === 0, char);
          continue;
        }
        if (html.startsWith("<!--", at)) this.state = "comment";
        else {
          this.state = "tag";
          if (/^<svg[\s>]/i.test(html.slice(at, at + 5))) this.drawings++;
          else if (/^<\/svg/i.test(html.slice(at, at + 5))) this.drawings--;
        }
      } else if (this.state === "comment") {
        if (char === ">" && html.slice(at - 2, at) === "--") this.state = "text";
      } else if (this.state === "tag") {
        if (char === ">") this.state = "text";
        else if (char === '"' || char === "'") this.state = char;
      } else if (char === this.state) this.state = "tag";
      push(false, char);
    }
    return pieces;
  }
}

class SlideTexts {
  private readonly info: SlideInfo;
  private readonly changed: Record<string, string>;
  private readonly editable: boolean;
  private readonly resized: string[];
  private readonly dictionary: Record<string, unknown>;
  private readonly images: Record<string, string>;
  /** Paths shown as a picture, found on the way. `known`: those of the whole
   *  slide, from an earlier reading. */
  readonly pictures = new Set<string>();
  private readonly known: Set<string>;

  constructor(
    info: SlideInfo,
    dictionary: Record<string, unknown>,
    changed: Record<string, string>,
    resized: string[],
    images: Record<string, string>,
    known: Set<string>,
    editable: boolean
  ) {
    this.images = images;
    this.known = known;
    this.resized = resized;
    this.info = info;
    this.dictionary = dictionary;
    this.changed = changed;
    this.editable = editable;
  }

  program(program: hbs.AST.Program, scope: Scope, place: Place): void {
    const body: hbs.AST.Statement[] = [];
    // Texts side by side are kept in one box: in a row (flex) each would
    // otherwise become a column of its own.
    let run: hbs.AST.Statement[] = [];
    let marked = 0;
    const flush = () => {
      if (marked > 0 && run.length > 3) body.push(...fragment("<span>"), ...run, ...fragment("</span>"));
      else body.push(...run);
      run = [];
      marked = 0;
    };

    for (const [at, node] of program.body.entries()) {
      if (node.type === "ContentStatement") {
        for (const piece of place.split((node as hbs.AST.ContentStatement).value)) {
          if (!piece.text) {
            flush();
            body.push(...this.withImages(node, piece.value, program.body[at + 1], scope));
          } else {
            const literal = this.literal(node, piece.value);
            if (literal.length > 1) marked++;
            run.push(...literal);
          }
        }
      } else if (node.type === "MustacheStatement") {
        const mustache = node as hbs.AST.MustacheStatement;
        const open = place.isText ? this.mark(mustache, scope) : null;
        const shown = this.withBold(mustache, scope, place.isText);
        if (open) marked++;
        run.push(...(open ? [...open, shown, ...fragment("</span>")] : [shown]));
      } else if (node.type === "BlockStatement") {
        flush();
        this.block(node as hbs.AST.BlockStatement, scope, place);
        body.push(node);
      } else run.push(node);
    }
    flush();
    program.body = body;
  }

  private block(block: hbs.AST.BlockStatement, scope: Scope, place: Place): void {
    const name = (block.path as hbs.AST.PathExpression).original;
    const loops = scope.loops + 1;
    const inside: Scope =
      name === "each"
        ? { ...scope, contexts: [...scope.contexts, rowOf(block.params[0], scope, this.info)], loops }
        : name === "times"
          ? { ...scope, loops }
          : name === "with"
            ? { ...scope, contexts: [...scope.contexts, resolve(block.params[0], scope, this.info)] }
            : scope;
    // A branch leaves the HTML where it found it, so `place` stays right.
    const missing = name === "if" || name === "unless" ? this.pictureAt(block.params[0], scope) : null;
    const without = missing && this.known.has(missing) ? { ...inside, missing } : inside;
    if (block.program) this.program(block.program, name === "unless" ? without : inside, place);
    if (block.inverse) this.program(block.inverse, name === "if" ? without : scope, place);
  }

  /** The path of a value that can be a picture's address. */
  private pictureAt(node: hbs.AST.Expression, scope: Scope): string | null {
    const target = resolve(node, scope, this.info);
    if (!target || target === "slide" || "split" in target) return null;
    const field = fieldAt(target.path, this.info);
    if (!field || !PICTURE_TYPES.has(field.type)) return null;
    // A list of pictures is not one: its items are.
    if (field.type === "image-list" && decode(target.path[target.path.length - 1]) === field.key) return null;
    return target.path.join("/");
  }

  /** Where the address of a picture comes from, when it isn't written there:
   *  `{{photo}}`, or `{{#if photo}}{{photo}}{{else}}assets/x.jpg{{/if}}`. */
  private source(next: hbs.AST.Statement | undefined, scope: Scope): { path: string; fallback?: string } | null {
    if (next?.type === "MustacheStatement") {
      const mustache = next as hbs.AST.MustacheStatement;
      const path = mustache.params.length ? null : this.pictureAt(mustache.path as hbs.AST.PathExpression, scope);
      return path === null ? null : { path };
    }
    if (next?.type !== "BlockStatement") return null;
    const block = next as hbs.AST.BlockStatement;
    if ((block.path as hbs.AST.PathExpression).original !== "if" || block.program.body.length !== 1) return null;
    const inner = this.source(block.program.body[0], scope);
    if (!inner || inner.path !== this.pictureAt(block.params[0], scope)) return null;
    const other = block.inverse?.body ?? [];
    if (!other.every((node) => node.type === "ContentStatement")) return inner;
    return { path: inner.path, fallback: other.map((node) => (node as hbs.AST.ContentStatement).value).join("") };
  }

  /** Literal HTML with its pictures marked, and the replaced ones replaced. */
  private withImages(node: hbs.AST.Statement, html: string, next: hbs.AST.Statement | undefined, scope: Scope): hbs.AST.Statement[] {
    const out: hbs.AST.Statement[] = [];
    let done = 0;
    for (const match of html.matchAll(SRC)) {
      const [whole, space, quote, address, closed] = match;
      const after = match.index + whole.length;
      let mark: string;
      let path: string;
      let shown = address;
      if (closed) {
        if (!address.trim()) continue;
        const change = this.images[address];
        if (change !== undefined) shown = Handlebars.escapeExpression(change);
        path = scope.missing ?? `${encode(IMAGES_KEY)}/${encode(address)}`;
        mark =
          scope.missing !== undefined
            ? `data-edit-img="${path}" data-edit-missing="1" `
            : `data-edit-img="${path}"${change === undefined ? "" : ` data-edit-fallback="${address}"`} `;
      } else {
        const source = address === "" && after === html.length ? this.source(next, scope) : null;
        if (!source) continue;
        this.pictures.add(source.path);
        path = source.path;
        mark = `data-edit-img="${path}"${source.fallback ? ` data-edit-fallback="${source.fallback}"` : ""} `;
      }
      // What stands in for a missing picture isn't the one that was resized or moved.
      const size = (closed && scope.missing !== undefined) || !this.isResized(path) ? "" : sizeCall(path, scope.loops, "picturePlace");
      if (!this.editable && shown === address && !size) continue;
      out.push(this.content(node, html.slice(done, match.index) + space));
      if (this.editable || size) out.push(...fragment((this.editable ? writePath(mark, scope.loops) : "") + size));
      out.push(this.content(node, `src=${quote}${shown}${closed}`));
      done = after;
    }
    out.push(this.content(node, html.slice(done)));
    return out;
  }

  /** The same value, showing its bold words in a text and leaving their marks
   *  out of an attribute. */
  private withBold(node: hbs.AST.MustacheStatement, scope: Scope, isText: boolean): hbs.AST.MustacheStatement {
    if (node.params.length) return node;
    const target = resolve(node.path as hbs.AST.PathExpression, scope, this.info);
    if (!target || target === "slide" || !holdsBold(target.path, this.info)) return node;
    const [call] = fragment(isText ? "{{boldText x}}" : "{{plainText x}}") as hbs.AST.MustacheStatement[];
    return { ...call, params: [node.path as hbs.AST.PathExpression], strip: node.strip };
  }

  /** Does this proposal resize the text at `path` (in any row of a list)? */
  private isResized(path: string): boolean {
    const pieces = path.split(/\u0000\d+\u0000/).map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const pattern = new RegExp(`^${pieces.join("\\d+")}$`);
    return this.resized.some((mark) => pattern.test(mark));
  }

  /** The opening mark of a shown value, or null when it can't be edited. For a
   *  client, only what a resized text needs. */
  private mark(node: hbs.AST.MustacheStatement, scope: Scope): hbs.AST.Statement[] | null {
    const helper = node.params.length ? (node.path as hbs.AST.PathExpression).original : null;
    if (helper && helper !== "richText" && helper !== "longDate") return null;
    const target = resolve(helper ? node.params[0] : (node.path as hbs.AST.PathExpression), scope, this.info);
    if (!target || target === "slide") return null;
    const path = target.path.join("/");
    const size = this.isResized(path) ? sizeCall(path, scope.loops) : "";
    if (!this.editable) return size ? fragment(`<span${size}>`) : null;
    const split = "split" in target ? ` data-edit-split="${target.split}" data-edit-part="${target.part}"` : "";
    const flags =
      (helper === "richText" ? ' data-edit-rich="1"' : "") +
      (helper === "longDate" ? ' data-edit-reshaped="1"' : "") +
      (helper !== "longDate" && holdsBold(target.path, this.info) ? ' data-edit-bold="1"' : "");
    const key = target.path[0] === TEXTS_KEY ? decode(target.path[3]) : null;
    const original = key !== null && key in this.changed ? this.original(boldHtml(this.dictionary[key])) : "";
    return fragment(writePath(`<span data-edit="${path}"${split}${flags}${original}`, scope.loops) + `${size}>`);
  }

  /** The template's own wording of a changed text, to undo the change. */
  private original(html: string): string {
    return ` data-edit-original="${Handlebars.escapeExpression(html).replace(/\{/g, "&#123;")}"`;
  }

  private literal(node: hbs.AST.Statement, value: string): hbs.AST.Statement[] {
    const text = value.trim();
    if (!/[\p{L}\p{N}]/u.test(text) || text.length < MIN_LITERAL) return [this.content(node, value)];
    const id = LITERAL + text;
    const change = this.changed[id];
    const shown = change === undefined ? text : boldHtml(change);
    const start = value.slice(0, value.indexOf(text));
    const end = value.slice(start.length + text.length);
    const path = [TEXTS_KEY, this.info.lang, this.info.slide, id].map(encode).join("/");
    const size = this.isResized(path) ? sizeCall(path, 0) : "";
    if (!this.editable && !size) return [this.content(node, start + shown + end)];
    return [
      this.content(node, start),
      ...fragment(
        this.editable
          ? `<span data-edit="${path}" data-edit-bold="1"${change === undefined ? "" : this.original(text)}${size}>`
          : `<span${size}>`
      ),
      this.content(node, shown),
      this.content(node, `</span>${end}`),
    ];
  }

  private content(node: hbs.AST.Statement, value: string): hbs.AST.ContentStatement {
    return { type: "ContentStatement", value, original: value as unknown as hbs.AST.StripFlags, loc: node.loc };
  }
}

function slideInfo(template: LoadedTemplate, slide: string, lang: string): SlideInfo {
  const expansion = template.blueprint.sections.find((section) => section.component === slide)?.expansion;
  return {
    slide,
    lang,
    repeat: typeof expansion === "object" && expansion.strategy === "repeat" ? expansion.collection : undefined,
    fields: new Map((template.inline?.forms ?? []).flatMap((step) => step.fields).map((field) => [field.key, field])),
  };
}

const start = (): Scope => ({ contexts: ["slide"], loops: 0 });

/** The paths a slide shows as pictures. */
function picturesOf(info: SlideInfo, html: string): Set<string> {
  const reader = new SlideTexts(info, {}, {}, [], {}, new Set(), true);
  reader.program(Handlebars.parse(html), start(), new Place());
  return reader.pictures;
}

/** The form fields a single-file template shows as pictures, as `field` or
 *  `list.field`. */
export function pictureFields(template: LoadedTemplate): Set<string> {
  const keys = new Set<string>();
  for (const [slide, component] of Object.entries(template.inline?.components ?? {})) {
    for (const path of picturesOf(slideInfo(template, slide, ""), component)) {
      keys.add(path.split("/").map(decode).filter((segment) => !/^(\d+|\u0000\d+\u0000)$/.test(segment)).join("."));
    }
  }
  return keys;
}

function textValues(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/** The texts of the template changed in this proposal, for one slide. */
function changedTexts(data: BusinessContext, lang: string, slide: string): Record<string, string> {
  const all = data[TEXTS_KEY] as Record<string, Record<string, Record<string, unknown>>> | undefined;
  return textValues(all?.[lang]?.[slide]);
}

/** The fixed texts of every slide (titles, labels), as this proposal words them. */
export function fixedTexts(template: LoadedTemplate, data: BusinessContext, lang: string): Record<string, Record<string, string>> {
  const slides = Object.entries(dictionaryFor(template, lang)).map(([slide, texts]) => {
    const own = textValues(texts);
    const changed = Object.entries(changedTexts(data, lang, slide)).filter(([key]) => key in own);
    return [slide, { ...own, ...Object.fromEntries(changed) }] as const;
  });
  return Object.fromEntries(slides.filter(([, texts]) => Object.keys(texts).length > 0));
}

/** `data` with some of those texts reworded, for this proposal only. */
export function withFixedTexts(data: BusinessContext, lang: string, texts: Record<string, Record<string, string>>): BusinessContext {
  const all = (data[TEXTS_KEY] ?? {}) as Record<string, Record<string, Record<string, unknown>>>;
  const slides = { ...all[lang] };
  for (const [slide, changes] of Object.entries(texts)) slides[slide] = { ...slides[slide], ...changes };
  return { ...data, [TEXTS_KEY]: { ...all, [lang]: slides } };
}

/**
 * Render one slide with the texts and pictures changed in this proposal; `editable` adds the
 * marks of the Edit page. Returns null when there is nothing to add (no bold
 * word either), so that the usual (cached) rendering is used.
 */
export function renderSlideTexts(
  template: LoadedTemplate,
  slide: string,
  html: string,
  data: BusinessContext,
  editable: boolean
): string | null {
  const lang = String(data[LANG_KEY] ?? "");
  const changed = changedTexts(data, lang, slide);
  const { [I18N_KEY]: ownTexts, ...values } = data;
  const resized = [SIZES_KEY, MOVES_KEY].flatMap((key) => Object.keys((data[key] as Record<string, unknown> | undefined) ?? {}));
  const images = textValues(data[IMAGES_KEY]);
  const isChanged = [resized, Object.keys(changed), Object.keys(images)].some((list) => list.length > 0);
  if (!editable && !isChanged && !JSON.stringify(values).includes("**")) return null;

  const info = slideInfo(template, slide, lang);
  const known = editable ? picturesOf(info, html) : new Set<string>();
  const program = Handlebars.parse(html);
  const dictionary = (ownTexts ?? {}) as Record<string, unknown>;
  new SlideTexts(info, dictionary, changed, resized, images, known, editable).program(program, start(), new Place());
  // The blank lines around blocks were removed by parse(): not a second time.
  return Handlebars.compile(program, { ignoreStandalone: true })({ ...data, [I18N_KEY]: { ...dictionary, ...changed } });
}
