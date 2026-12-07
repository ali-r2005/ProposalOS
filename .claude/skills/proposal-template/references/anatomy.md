# ProposalOS template anatomy

A template is one folder: `templates/<template-id>/`. The app finds it automatically (no registration). The folder name **must equal** `manifest.json → id` (lowercase, digits, dashes).

```
templates/<template-id>/
  manifest.json      required — name, language(s), plugins
  i18n/<lang>.json   static slide text per language (multi-language templates)
  blueprint.yaml     required — slide order and where each slide's data comes from
  tokens.css         colours, fonts, radii as CSS variables (the only place raw colour values live)
  form/*.json        wizard steps; every JSON file = one step, ordered by file name
  components/<name>/<name>.html   one slide layout (Handlebars + Tailwind)
  components/<name>/schema.json   documents the fields the slide reads
  assets/            images, logos, SVGs — referenced as "assets/<file>"
  providers/*.ts     optional — reshape/fetch data for `source: database` sections
  plugins/*.ts       optional — prefill the form on open (listed in manifest "plugins")
  prompts/*.md       optional — AI prompts for `source: ai` sections (folder may also be spelled `propmts/`)
  claude-guide.md    optional — instructions for Claude when it fills the template through the connector
  db/schema.ts       optional — template-owned tables under pgSchema("tmpl_<id>")
```

## manifest.json

```json
{
  "id": "wedding-proposal",
  "name": "Wedding Proposal",
  "version": "0.1.0",
  "author": "Tendencia Events",
  "lang": "en",
  "description": "One line shown in the template picker",
  "plugins": [],
  "canvas": { "width": 1920, "height": 1080, "aspectRatio": "16:9" }
}
```
`"recomputeOnEdit": true` (optional) makes every edit (the Edit page's autosave, the connector's `update_proposal`) re-run the template's providers, so values they compute from the form follow the edits. Use it when the slides are shaped by a provider and there is no AI text; without it, edits redraw the saved values as they are.

`"switch": { "key": "deck", "label": "Deck", "options": [{ "label": "Reco", "value": "reco" }, …] }` (optional) shows buttons on the proposal page; choosing one saves `key` = value in the proposal's context (not a form field; a proposal without it is on the first option) and rebuilds the slides like an edit (hand edits on slides are replaced). Use it for variants of one deck built from the same answers, e.g. reco vs conf call; the provider gates sections by leaving their lists empty. Keep option labels short.

`lang` is the language of the template's own content (labels, slide text, prompts) — not the app UI language. `plugins` lists file names in `plugins/` (no extension); omit or `[]` for none.

## blueprint.yaml

Ordered list of sections. Each section renders one component.

```yaml
sections:
  - id: cover                 # unique
    component: cover          # folder name under components/
    source: manual            # static | manual | database | ai
    expansion: single

  - id: hotel-detail
    component: hotel-detail
    source: database
    provider: accommodation   # providers/accommodation.ts
    expansion:
      strategy: repeat        # one slide per item
      collection: hotels      # context key holding the list
    dependsOn: [accommodation]

  - id: intro
    component: intro
    source: ai
    prompt: destination       # prompts/destination.md
    expansion: single
```

Sources:
- `static` — no data needed; optional inline `static:` block whose keys are merged into the context.
- `manual` — values come from the form as-is (form field `key` = context key).
- `database` — runs `providers/<provider>.ts`; whatever it returns is merged into the context.
- `ai` — runs `prompts/<prompt>.md`; the JSON it returns is merged into the context.

Expansion:
- `single` — one slide. With `collection:` set, the slide is skipped when that value is missing or an empty list.
- `repeat` + `collection` — one slide per list item. The item's fields are available directly (`{{name}}`), plus `{{index}}`.
- `chunk` + `collection` + `size` — groups of `size` items per slide, available as `{{#each items}}`.
- `parse: json` (with any strategy) — the collection may be JSON text, e.g. a textarea where people paste a list. It's parsed before expanding: a bare list, or `{"<collection>": [...]}`. Invalid JSON stops the build with a clear error. No provider needed.

`dependsOn` lists section ids or provider names that must run first.

`speakerNote` (optional) — the default presenter note for each slide of the section: Handlebars text rendered with that slide's data (plain text, not HTML-escaped). Either one string, or one per language code (`speakerNote: { fr: "…", en: "…" }`, falls back to the manifest's `lang`). Private: shown only in the presenter view, never in the slides, share link or PDF; a note the presenter types replaces it. Keys follow the slides (`<sectionId>#<n>`), so each repeated slide gets its own note.

## Context — what a component can read

One flat object, built in this order: form values → static blocks → provider results → AI results. Every component reads from it with Handlebars. Keys with dashes need brackets: `{{[event-name]}}`.

## form/*.json

```json
{
  "id": "event",
  "title": "Event",
  "description": "Shown under the step title",
  "fields": [
    { "key": "event-name", "label": "Event name", "type": "text", "required": true, "placeholder": "e.g. …" }
  ]
}
```
Field types: `text`, `textarea`, `number`, `email`, `url`, `select` (with `options` or `optionsFrom`), `image-list` (array of URLs), `record-list` (array of objects; needs `itemLabel` + `itemFields`). Optional: `min`, `max` (list sizes), `placeholder`, `accept`. **`min`/`max` count list items only** — never put them on `text`/`number` fields: the wizard counts a non-list value as 0 items, so `"min": 1` on a number field blocks the Next button forever.

`select` from a provider: `"optionsFrom": { "provider": "hotels", "collection": "hotels", "valueKey": "id", "labelKey": "name" }`.

## components/<name>/<name>.html

Also accepted: `components/<name>/component.html` or `components/<name>.html`. See SKILL.md → "Component rules".

## components/<name>/schema.json

Documentation for humans and Claude — not enforced by the engine. Keep it in sync with the fields the HTML reads.

```json
{
  "id": "hotel-detail",
  "name": "Hotel Detail Slide",
  "description": "Repeated once per hotel (repeat over `hotels`).",
  "requiredProps": {
    "name": { "type": "string" },
    "images": { "type": "array", "items": { "type": "string", "format": "url" } }
  }
}
```

## providers/<name>.ts (strict contract)

```ts
export const provider = {
  name: "activities",
  description: "Shapes form activities for the activity slides.",
  async execute(context: Record<string, any>): Promise<Record<string, any>> {
    const rows = Array.isArray(context["catalogue-activities"]) ? context["catalogue-activities"] : [];
    return { activities: rows.map((r) => ({ name: r["activity-name"] ?? "" })) };
  },
};
```
- Named export `provider` only — no default/function/class exports.
- Plain `.ts`, run by Node directly (no build step). Imports between template files are relative **with `.ts`**: `import { x } from "./helpers.ts"`.
- Calling the Frappe CRM: import the shared integration client, never copy it: `import { frappeGetDoc, frappeUrl, isFrappeConfigured } from "../../../lib/integrations/frappe/client.ts"`.
- Calling another external API: use built-in `fetch` (never axios), following `lib/integrations/frappe/client.ts`. A new app gets its own `lib/integrations/<id>/` (client + `index.ts` registered in `lib/integrations/registry.ts`, which adds it to the settings connection check).
- Database access: `import { getDb } from "../db/client.ts"` (one-line shim to the engine client).
- Any npm package imported here must also be added to `serverExternalPackages` and `outputFileTracingIncludes` in `next.config.js`.

## plugins/<name>.ts (strict contract)

```ts
export const plugin = {
  name: "prefill-x",
  description: "…",
  trigger: "onMount" as const,
  async execute(context: Record<string, any>): Promise<Record<string, any>> {
    return { "event-name": "…" };   // partial form values; user input always wins
  },
};
```
Runs only when listed in `manifest.json → plugins`.

## prompts/<name>.md

Markdown prompt rendered with Handlebars against the context. Must end by demanding JSON only:

```
Return ONLY this JSON: { "destination-paragraphs": ["…", "…"] }

Output format: Valid JSON only.
```
The returned keys are merged into the context, so components read them like any other field.

## claude-guide.md

Optional Markdown at the template root. The connector's `get_template_form` returns it as `guide`, and Claude follows it when building a proposal from this template: which plugin to run first, the questions to ask, what to get approved before writing, how to write each creative field (length, tone, line formats, values that must match), and which fields to leave alone. The engine passes it through without reading it. Example: `templates/reco-events/claude-guide.md`.

## Languages (e.g. FR + EN in one template)

One template folder renders every language; there are no `-en` copies.
- `manifest.json`: `lang` = default language, `languages` = all of them (`["fr", "en"]`).
- `i18n/<lang>.json`: nested `{ "<componentCamelCase>": { "<key>": "text" } }`, same keys in every file. A key missing in one language falls back to the default language.
- Components read it as `t`: `{{t.closingThanks.signoff}}`, also inside attributes (`alt="{{t.ideaBox.imageAlt}}"`). Handlebars escapes the value, so write plain text (`&`, not `&amp;`).
- The engine reserves two context keys, added while building and rendering and never saved in the context: `lang` (the proposal's language code — stored in the `proposals.lang` column, passed to plugins via the query string and to providers/prompts in the context) and `t` (the dictionary). Never use either as a field or provider key.
- Plugins/providers pick translated upstream data with `context.lang`; e.g. the catalogue plugins match the CRM record's `translations[].language` and fall back to the base field. Prompts set the output language with `{{t.meta.languageName}}`.
- Form labels stay in the default language (they're for staff).
