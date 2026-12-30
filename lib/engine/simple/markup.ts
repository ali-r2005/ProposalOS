import Handlebars from "handlebars";

/**
 * What a slide of a single-file template may contain. These slides are written
 * by people outside the code base and shown on public pages of this app, so
 * markup is accepted only when it is on the lists below.
 *
 * The HTML and the `{{ }}` logic are read together: every block has to end
 * where it began (same place in the HTML, same open tags). What a slide can
 * turn into is therefore always the markup checked here, whatever the values.
 */

const TAGS = new Set(
  ("a article aside b blockquote br div em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img li main ol p small span strong sub sup u ul " +
    "table thead tbody tfoot tr th td colgroup col svg g path circle ellipse rect line polyline polygon").split(" ")
);
const VOID_TAGS = new Set(["br", "col", "hr", "img"]);

const ATTRIBUTES = new Set(
  ("class style src alt title href target rel role width height colspan rowspan span viewbox xmlns fill stroke stroke-width stroke-linecap stroke-linejoin " +
    "stroke-dasharray opacity d cx cy r rx ry x y x1 y1 x2 y2 points transform data-field").split(" ")
);

/** A link must say where it leads: a typed value alone could be a script. */
const LINK = /^(https:\/\/[a-z0-9]|mailto:|tel:)/i;

const HELPERS = new Set(["add", "limit", "isEqual", "listSize", "splitWords", "splitParagraphs", "isLongerThan", "richText", "longDate"]);
const LOOPS = new Set(["each", "times"]);
const BLOCKS = new Set(["if", "unless", "with", ...LOOPS]);
/** Names Handlebars gives a meaning of its own. */
const INTERNAL = new Set(["log", "lookup", "helperMissing", "blockHelperMissing"]);
/** Loops inside loops multiply, and could make a slide too big to show. */
const MAX_NESTED_LOOPS = 3;

/** Where the reader is: between tags, inside a tag, or inside an attribute. */
type Place = { in: "text" } | { in: "tag"; tag: string } | { in: "value"; tag: string; attribute: string; quote: string; start: string };

class MarkupError extends Error {}

function refuse(message: string): never {
  throw new MarkupError(message);
}

class Reader {
  place: Place = { in: "text" };
  open: string[] = [];
  /** False once the reader left the attribute it started in. */
  quoteFree = true;

  /** Read a piece of literal HTML. The spaces are listed one by one because `\s`
   *  also matches some that a browser reads as part of a name or a value. */
  read(html: string): void {
    let at = 0;
    const take = (pattern: RegExp): RegExpExecArray | null => {
      pattern.lastIndex = at;
      const match = pattern.exec(html);
      if (match) at = pattern.lastIndex;
      return match;
    };

    while (at < html.length) {
      if (this.place.in === "text") {
        take(/[^<]*/y);
        if (at >= html.length) return;
        if (take(/<!--(?![>-])[^<>]*?-->/y)) continue;
        const tag = take(/<(\/?)([a-z][a-z0-9]*)(?=[ \t\r\n\f/>])/iy);
        if (!tag) refuse(`can't read "${html.slice(at, at + 30).split("\n")[0]}" (write a plain < as &lt;)`);
        const name = tag[2].toLowerCase();
        if (!TAGS.has(name)) refuse(`<${name}> isn't allowed`);
        if (tag[1]) this.close(name, Boolean(take(/[ \t\r\n\f]*>/y)));
        else this.place = { in: "tag", tag: name };
      } else if (this.place.in === "tag") {
        const { tag } = this.place;
        take(/[ \t\r\n\f]*/y);
        if (at >= html.length) return;
        const end = take(/(\/?)>/y);
        if (end) {
          if (!end[1] && !VOID_TAGS.has(tag)) this.open.push(tag);
          else if (end[1] && !VOID_TAGS.has(tag) && !this.open.includes("svg") && tag !== "svg") refuse(`<${tag}/> has to be written <${tag}></${tag}>`);
          this.place = { in: "text" };
          continue;
        }
        const attribute = take(/([a-z][a-z0-9-]*)[ \t\r\n\f]*=[ \t\r\n\f]*(["'])/iy);
        if (!attribute) refuse(`<${tag}> has something that isn't written name="value": "${html.slice(at, at + 30).split("\n")[0]}"`);
        const name = attribute[1].toLowerCase();
        if (!ATTRIBUTES.has(name)) refuse(`the attribute ${name} isn't allowed`);
        this.place = { in: "value", tag, attribute: name, quote: attribute[2], start: "" };
      } else {
        const end = html.indexOf(this.place.quote, at);
        this.value(html.slice(at, end < 0 ? undefined : end));
        if (end < 0) return;
        if (this.place.attribute === "href" && !LINK.test(this.place.start)) refuse("a link (href) has to begin with https://, mailto: or tel:");
        this.place = { in: "tag", tag: this.place.tag };
        this.quoteFree = false;
        at = end + 1;
      }
    }
  }

  private value(text: string): void {
    if (this.place.in === "value") this.place.start = (this.place.start + text).slice(0, 40);
  }

  private close(name: string, complete: boolean): void {
    if (!complete) refuse(`</${name}> isn't closed properly`);
    const last = this.open.pop();
    if (last !== name) refuse(last ? `</${name}> closes a <${last}>` : `</${name}> closes nothing that was opened in the same place`);
  }

  /** A `{{ }}` is only possible between tags or inside a quoted value. */
  insert(): void {
    if (this.place.in === "tag") refuse(`<${this.place.tag}> has a {{ }} outside of a quoted value`);
    // Marks the spot, so that a link can't begin with a value.
    this.value("\u0000");
  }
}

function checkValue(node: hbs.AST.Expression): void {
  if (node.type === "SubExpression") checkCall(node as hbs.AST.SubExpression);
  else if (node.type === "PathExpression" && (node as hbs.AST.PathExpression).parts.some((part) => INTERNAL.has(String(part)))) {
    refuse(`{{${(node as hbs.AST.PathExpression).original}}} isn't allowed`);
  }
}

function checkCall(node: Pick<hbs.AST.SubExpression, "path" | "params" | "hash">): void {
  const name = (node.path as hbs.AST.PathExpression).original;
  if (!HELPERS.has(name)) refuse(`there is no helper "${name}"`);
  if (node.hash?.pairs.length) refuse(`"${name}" takes no name=value options`);
  node.params.forEach(checkValue);
}

function walk(program: hbs.AST.Program, reader: Reader | null, loops: number): void {
  for (const node of program.body) {
    switch (node.type) {
      case "ContentStatement":
        reader?.read((node as hbs.AST.ContentStatement).value);
        break;
      case "CommentStatement":
        break;
      case "MustacheStatement": {
        const mustache = node as hbs.AST.MustacheStatement;
        if (!mustache.escaped) refuse("uses {{{ }}} or {{& }}, which would insert a typed value as raw HTML");
        if (mustache.params.length || mustache.hash?.pairs.length) checkCall(mustache as unknown as hbs.AST.SubExpression);
        else checkValue(mustache.path);
        reader?.insert();
        break;
      }
      case "BlockStatement": {
        const block = node as hbs.AST.BlockStatement;
        const name = String(block.path.original);
        if (!BLOCKS.has(name)) refuse(`there is no block {{#${name}}}`);
        if (block.params.length !== 1 || block.hash?.pairs.length) refuse(`{{#${name}}} takes exactly one value`);
        block.params.forEach(checkValue);
        const depth = loops + (LOOPS.has(name) ? 1 : 0);
        if (depth > MAX_NESTED_LOOPS) refuse(`has more than ${MAX_NESTED_LOOPS} loops inside each other`);
        reader?.insert();
        for (const branch of [block.program, block.inverse]) if (branch) walkBranch(branch, name, reader, depth);
        break;
      }
      default:
        refuse("uses a {{ }} feature that isn't allowed (partials and decorators)");
    }
  }
}

/** One branch of a block: it must leave the HTML exactly as it found it. */
function walkBranch(branch: hbs.AST.Program, name: string, reader: Reader | null, loops: number): void {
  if (!reader) return walk(branch, null, loops);
  const { place } = reader;
  const inner = new Reader();
  // Inside a value the quote may not appear at all: seeing it ends the value.
  if (place.in === "value") inner.place = { ...place, start: "\u0000" };
  walk(branch, inner, loops);
  const samePlace =
    place.in === "value"
      ? inner.place.in === "value" && inner.quoteFree
      : inner.place.in === "text";
  if (!samePlace || inner.open.length) refuse(`{{#${name}}} has to open and close its tags and quotes inside the block`);
}

/** Problems in a slide's HTML; empty when it is safe to show. */
export function markupProblems(html: string): string[] {
  return problemsOf(html, new Reader());
}

/** The same for plain text with `{{ }}` (presenter notes). */
export function textProblems(text: string): string[] {
  return problemsOf(text, null);
}

function problemsOf(source: string, reader: Reader | null): string[] {
  let program: hbs.AST.Program;
  try {
    program = Handlebars.parse(source);
  } catch (error) {
    return [`has a broken {{ }}: ${(error as Error).message.split("\n")[0]}`];
  }
  try {
    walk(program, reader, 0);
    if (reader && reader.place.in !== "text") refuse("ends in the middle of a tag");
    if (reader?.open.length) refuse(`never closes <${reader.open.at(-1)}>`);
    return [];
  } catch (error) {
    if (error instanceof MarkupError) return [error.message];
    throw error;
  }
}
