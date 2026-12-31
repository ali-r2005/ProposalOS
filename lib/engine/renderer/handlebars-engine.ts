import Handlebars from "handlebars";
import type { BusinessContext } from "@/lib/engine/types";

/** Compiled-template cache keyed by the raw HTML string. */
const cache = new Map<string, Handlebars.TemplateDelegate>();

/** Upper bound for `{{#times}}`, so a bad value can't render a huge page. */
const MAX_TIMES = 100;

/** Any value as a finite number (form values often arrive as strings). */
function toNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** A non-negative whole number, for counts. */
function toCount(value: unknown): number {
  return Math.max(0, Math.floor(toNumber(value)));
}

// Generic display helpers available to every template. They know nothing
// about any template's data, so templates can show form values directly
// instead of needing a provider to precompute display shapes.
// Handlebars passes its options object as the last argument, so a missing
// argument arrives as that object and toNumber() reads it as 0.

/** `{{add index 1}}` → index + 1. */
Handlebars.registerHelper("add", (a: unknown, b: unknown) => toNumber(a) + toNumber(b));

/** `{{#times category}}★{{else}}–{{/times}}` → the block repeated N times
 *  (`@index`, `@first`, `@last` available), or the else block when N is 0. */
Handlebars.registerHelper("times", function (this: unknown, n: unknown, options: Handlebars.HelperOptions) {
  const count = Math.min(MAX_TIMES, toCount(n));
  if (count === 0) return options.inverse(this);
  let out = "";
  for (let i = 0; i < count; i++) {
    const data = Handlebars.createFrame(options.data);
    data.index = i;
    data.first = i === 0;
    data.last = i === count - 1;
    out += options.fn(this, { data });
  }
  return out;
});

/** `{{#each (limit items 4)}}` → the first N items of a list. */
Handlebars.registerHelper("limit", (list: unknown, n: unknown) =>
  Array.isArray(list) ? list.slice(0, toCount(n)) : []
);

// A helper hides a context value of the same name (`{{count}}` would call a
// `count` helper), so new helpers get camelCase names: form keys are kebab-case.

/** `{{#if (isEqual a b)}}`: same value. Compared as text, since form values often
 *  arrive as strings. */
Handlebars.registerHelper("isEqual", (a: unknown, b: unknown) => String(a ?? "") === String(b ?? ""));

/** `{{listSize items}}` → how many items a list has (0 when it isn't a list). */
Handlebars.registerHelper("listSize", (list: unknown) => (Array.isArray(list) ? list.length : 0));

/** Typed text as a list. A value that is already a list is kept. */
function toList(value: unknown, separator: RegExp): string[] {
  const parts = Array.isArray(value) ? value : typeof value === "string" ? value.split(separator) : [];
  return parts.map((part) => String(part).trim()).filter(Boolean);
}

/** `{{#each (splitWords keywords)}}` → text separated by commas or new lines. */
Handlebars.registerHelper("splitWords", (value: unknown) => toList(value, /[,\n]/));

/** `{{#each (splitParagraphs description)}}` → text separated by blank lines. */
Handlebars.registerHelper("splitParagraphs", (value: unknown) => toList(value, /\n\s*\n/));

/** `{{#if (isLongerThan 2000 a b)}}`: true when the texts together have more
 *  characters than that, to give a long text a smaller size. */
Handlebars.registerHelper("isLongerThan", (max: unknown, ...args: unknown[]) => {
  const texts = args.slice(0, -1).filter((value): value is string => typeof value === "string");
  return texts.reduce((total, text) => total + text.length, 0) > toNumber(max);
});

/** Bold as it is typed and saved: `**words**`. */
const BOLD = /\*\*(\S(?:.*?\S)?)\*\*/g;

/** Typed text as safe HTML, with `**bold**` in bold. */
export function boldHtml(value: unknown): string {
  return Handlebars.escapeExpression(value as string).replace(BOLD, "<strong>$1</strong>");
}

/** Typed text without its bold marks, for where bold can't be shown. */
export function withoutBold(value: string): string {
  return value.replace(BOLD, "$1");
}

// Not for templates to write: the engine puts these around the texts of a
// single-file template (lib/engine/simple/slide-text.ts).
Handlebars.registerHelper("boldText", (value: unknown) => new Handlebars.SafeString(boldHtml(value)));
Handlebars.registerHelper("plainText", (value: unknown) => (typeof value === "string" ? withoutBold(value) : value));

/** `{{richText text}}` → typed text with its line breaks, and `**bold**` in bold.
 *  Everything else is escaped, so the text can't add markup to the slide. */
Handlebars.registerHelper("richText", (value: unknown) => {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const html = boldHtml(String(value).trim()).replace(/\r?\n/g, "<br>");
  return new Handlebars.SafeString(html);
});

/** `{{longDate day}}` → "18 novembre 2026", in the proposal's language. A value
 *  that isn't a `2026-11-18` date (typed text, a period) is shown as it is. */
Handlebars.registerHelper("longDate", (value: unknown, options: Handlebars.HelperOptions) => {
  const day = typeof value === "string" ? /^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$/.exec(value.trim())?.[1] : undefined;
  const date = day ? new Date(`${day}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return value ?? "";
  const root = options.data?.root as { lang?: unknown } | undefined;
  const lang = typeof root?.lang === "string" ? root.lang : "en";
  // Plain "en" is American ("November 18, 2026"); day first everywhere else.
  const text = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { dateStyle: "long", timeZone: "UTC" }).format(date);
  // French writes the first of the month "1er", which Intl doesn't.
  return lang.startsWith("fr") ? text.replace(/^1 /, "1er ") : text;
});

/**
 * Compile (once) and render a Handlebars template string with the given data.
 * Built-in helpers plus the generic ones registered above.
 */
export function render(htmlTemplate: string, data: BusinessContext): string {
  let compiled = cache.get(htmlTemplate);
  if (!compiled) {
    compiled = Handlebars.compile(htmlTemplate);
    cache.set(htmlTemplate, compiled);
  }
  return compiled(data);
}

/** Compiled plain-text templates (no HTML escaping), keyed by source. */
const textCache = new Map<string, Handlebars.TemplateDelegate>();

/**
 * Render a Handlebars template as plain text: values are not HTML-escaped
 * ("Smile & Co" stays as is). For text shown outside the slides' HTML, such
 * as presenter notes. Same helpers as render().
 */
export function renderText(textTemplate: string, data: BusinessContext): string {
  let compiled = textCache.get(textTemplate);
  if (!compiled) {
    compiled = Handlebars.compile(textTemplate, { noEscape: true });
    textCache.set(textTemplate, compiled);
  }
  return compiled(data);
}
