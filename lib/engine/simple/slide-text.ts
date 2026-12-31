import Handlebars from "handlebars";
import { boldHtml } from "@/lib/engine/renderer/handlebars-engine";
import type { BusinessContext, FormField, LoadedTemplate } from "@/lib/engine/types";
import { SIZES_KEY, sizeOf } from "@/lib/forms/text-size";
import { I18N_KEY, LANG_KEY } from "@/lib/engine/i18n/language";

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
 * Any text can hold `**bold**` words, whether or not its template planned for it.
 */
export const TEXTS_KEY = "_texts";

/** Text written straight in the HTML is known by its original wording. */
const LITERAL = "~";
const MIN_LITERAL = 2;
/** Values a person writes freely. In the others (a number, a choice) bold marks
 *  would change what the value is. */
const FREE_TEXT = new Set(["text", "textarea"]);

/** Where a name leads: a path in the values, one piece of a split text, the
 *  slide itself, or nowhere a person could edit. */
type Target = { path: string[] } | { path: string[]; split: "paragraphs" | "words"; part: string } | "slide" | null;

interface Scope {
  /** What `this` is, innermost last. */
  contexts: Target[];
  /** Loops around, to write `@index` of an outer one. */
  loops: number;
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
  const size = sizeOf(data?.root as Record<string, unknown> | undefined, args.join(""));
  return size === 1 ? "" : new Handlebars.SafeString(` style="font-size: ${size}em"`);
});
const fragment = (source: string): hbs.AST.Statement[] => Handlebars.parse(source).body;
const isPath = (node: hbs.AST.Node): node is hbs.AST.PathExpression => node.type === "PathExpression";

/** Loop indexes are written as `{{ }}` in the path; `@` counts from where it is read. */
const indexAt = (level: number) => `\u0000${level}\u0000`;
const writePath = (text: string, loops: number): string =>
  text.replace(/\u0000(\d+)\u0000/g, (_, level) => (level === "0" ? "{{@root.index}}" : `{{@${"../".repeat(loops - Number(level))}index}}`));

/** The same path as arguments of `textSize`. */
const sizeCall = (path: string, loops: number): string =>
  `{{textSize ${path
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

/** Can the text saved at `path` hold bold words? */
function holdsBold(path: string[], info: SlideInfo): boolean {
  if (path[0] === TEXTS_KEY) return true;
  let field: FormField | undefined;
  for (const segment of path.map(decode)) {
    if (/^(\d+|\u0000\d+\u0000)$/.test(segment)) continue;
    field = field ? field.itemFields?.find((candidate) => candidate.key === segment) : info.fields.get(segment);
    if (!field) return false;
  }
  return field !== undefined && FREE_TEXT.has(field.type);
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

  constructor(
    info: SlideInfo,
    dictionary: Record<string, unknown>,
    changed: Record<string, string>,
    resized: string[],
    editable: boolean
  ) {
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

    for (const node of program.body) {
      if (node.type === "ContentStatement") {
        for (const piece of place.split((node as hbs.AST.ContentStatement).value)) {
          if (!piece.text) {
            flush();
            body.push(this.content(node, piece.value));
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
        ? { contexts: [...scope.contexts, rowOf(block.params[0], scope, this.info)], loops }
        : name === "times"
          ? { ...scope, loops }
          : name === "with"
            ? { ...scope, contexts: [...scope.contexts, resolve(block.params[0], scope, this.info)] }
            : scope;
    // A branch leaves the HTML where it found it, so `place` stays right.
    if (block.program) this.program(block.program, inside, place);
    if (block.inverse) this.program(block.inverse, scope, place);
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

/** The texts of the template changed in this proposal, for one slide. */
function changedTexts(data: BusinessContext, lang: string, slide: string): Record<string, string> {
  const all = data[TEXTS_KEY] as Record<string, Record<string, Record<string, unknown>>> | undefined;
  const texts = all?.[lang]?.[slide];
  if (!texts || typeof texts !== "object") return {};
  return Object.fromEntries(Object.entries(texts).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/**
 * Render one slide with the texts changed in this proposal; `editable` adds the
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
  const resized = Object.keys((data[SIZES_KEY] as Record<string, unknown> | undefined) ?? {});
  if (!editable && resized.length === 0 && Object.keys(changed).length === 0 && !JSON.stringify(values).includes("**")) return null;

  const expansion = template.blueprint.sections.find((section) => section.component === slide)?.expansion;
  const info: SlideInfo = {
    slide,
    lang,
    repeat: typeof expansion === "object" && expansion.strategy === "repeat" ? expansion.collection : undefined,
    fields: new Map((template.inline?.forms ?? []).flatMap((step) => step.fields).map((field) => [field.key, field])),
  };
  const program = Handlebars.parse(html);
  const dictionary = (ownTexts ?? {}) as Record<string, unknown>;
  new SlideTexts(info, dictionary, changed, resized, editable).program(program, { contexts: ["slide"], loops: 0 }, new Place());
  // The blank lines around blocks were removed by parse(): not a second time.
  return Handlebars.compile(program, { ignoreStandalone: true })({ ...data, [I18N_KEY]: { ...dictionary, ...changed } });
}
