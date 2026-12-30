/** `<p class="…">{{key}}</p>` or `{{helper key}}`, and nothing else inside. */
const VALUE_ONLY = /<([a-z][a-z0-9]*)((?:"[^"]*"|[^"<>])*)>(\s*\{\{\s*(?:[a-zA-Z]+\s+)?(?:\[([^\]]+)\]|([\p{L}\p{N}_-]+))\s*\}\}\s*)<\/\1>/gu;

/**
 * Mark each element that shows one form value with `data-field="<key>"`: the
 * Edit page uses it to let people type on the slide or jump to the field.
 * Template authors don't have to know about it. Values inside `{{#each}}`
 * belong to a list's row, not to a field, and are left alone.
 */
export function markFields(html: string, keys: Set<string>): string {
  return html.replace(VALUE_ONLY, (whole, tag, attributes, content, bracketed, plain, offset: number) => {
    const key: string = bracketed ?? plain;
    if (!keys.has(key) || /[\s"]/.test(key) || /\bdata-field\b/.test(attributes)) return whole;
    const before = html.slice(0, offset);
    const inList = before.split("{{#each").length > before.split("{{/each").length;
    return inList ? whole : `<${tag}${attributes} data-field="${key}">${content}</${tag}>`;
  });
}
