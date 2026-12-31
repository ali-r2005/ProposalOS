# CLAUDE.md — Rules & Constraints

## Core Rule: ENGINE IS AGNOSTIC
**No hardcoded domain logic.** Swap `tendencia-event-proposal` with `wedding-proposal` → engine code doesn't change.
- ❌ No "if hotel/event/activity" logic
- ✅ All business logic → templates

## Three Locked Decisions
1. **Forms:** 3 separate JSON files (`client.json`, `event.json`, `selections.json`) — route `/api/templates/[id]/forms`
2. **HTML:** Tailwind + CSS variables only (`var(--brand-primary)`). No inline styles, `<link>`, or hex colors.
3. **Form Fields:** Use `key` property (maps to context). Field: `{key, type, label, required}`

## Must Do
- Keep engine agnostic (no domain concepts)
- TypeScript strict mode
- Load all form JSON files
- Providers: `export const provider = {name, description, async execute(context)}`
- Handlebars for templating
- Claude Sonnet for AI
- Read files from disk, parse YAML/JSON
- CSS variables for all colors
- Error handling + graceful fallbacks

## Must NOT Do
- ❌ Hardcode hex colors, `<style>`, `<link>` in components
- ❌ Relative imports outside `lib/` (use `@/` alias) — **exception:** templates use relative `.ts` imports
- ❌ Add unused deps
- ❌ Use decorators, experimental TS, or bloated packages
- ❌ Modify template structure
- ❌ Use NextAuth, non-Drizzle ORMs, or client-side PDF libs

## HTTP (Strict)
- ✅ Engine code (`app/`, `components/`, `lib/`) uses `axios` only: `import { http, toErrorMessage } from "@/lib/utils/http";`
- ❌ Engine code never uses `fetch()`
- Response: `res.data` (not `res.json()`)
- Errors: `toErrorMessage(err, "fallback")`
- **Exception — template `providers/*.ts` and `plugins/*.ts` calling an external third-party API (not the engine's own `/api/*` routes): use the built-in `fetch`, not `axios`.**
  Reason: these files are loaded via runtime `nativeImport()` (see Server External Packages Rule below), invisible to Vercel's output file tracer. `axios` pulls in a chain of transitive npm dependencies (`form-data`, `proxy-from-env`, `follow-redirects`, `https-proxy-agent`, and *their* own sub-dependencies) that the tracer cannot discover through that runtime import path — each missing package only surfaces one at a time in production (`Cannot find package 'form-data'`, then `'proxy-from-env'`, ...), and neither `serverExternalPackages` nor a hand-maintained `outputFileTracingIncludes` glob list reliably closes the gap. `fetch` is a Node global with zero `node_modules` footprint, so there is nothing for the tracer to miss. See `lib/integrations/frappe/client.ts` for the pattern (retry-with-backoff wrapper around `fetch`, `AbortController` for timeouts).
  This exception does not apply to a provider/plugin calling this app's own `/api/*` routes — that's engine-internal traffic and should still go through `lib/utils/http.ts`.

## Dependencies (Locked)
✅ next, react, typescript, handlebars, @anthropic-ai/sdk, yaml, zod, axios, tailwindcss, autoprefixer, puppeteer, drizzle-orm, drizzle-kit, postgres, dotenv, @grapesjs/studio-sdk (visual proposal editor — free plan: default `web` project type + custom `devices` sized to the slide artboard; no `studio-sdk-plugins` — those (`presetPrintable`, `canvasAbsoluteMode`, `canvasFullSize`, etc.) are paid Startup-plan or print/pagination-oriented and crop+corrupt fixed-size absolute-positioned slides), marked (Markdown → HTML for the public `/docs` pages, `lib/docs/markdown.ts`), @modelcontextprotocol/sdk (the MCP server at `/api/mcp`, `lib/mcp/`)

## Server External Packages Rule
Template files loaded via native `import()` (not webpack), straight from their `.ts` source —
**no compile step**: Node runs the TypeScript directly (type-stripping), there is no
`scripts/compile-templates.js` and no `.js` build artifacts in `templates/`. If package imported
in `providers/*.ts` or `db/*.ts`:
1. Add to `serverExternalPackages` in `next.config.js`
2. Add to `outputFileTracingIncludes` (for Vercel deployment)

```javascript
// next.config.js
serverExternalPackages: ["handlebars", "drizzle-orm", "postgres"],
outputFileTracingIncludes: {
  "/api/**/*": [
    "./templates/**/*",
    // Any lib/*.ts file reached by a template's relative import (e.g. the
    // db/client.ts shim below) must be force-included too — it's outside
    // templates/ so the first glob misses it, and Vercel's static tracer
    // can't see it either since it's only ever reached by a runtime string
    // specifier, never a static `@/...` import.
    "./lib/db/client.ts",
    "./lib/utils/error-handler.ts",
    "./node_modules/drizzle-orm/**/*",
    "./node_modules/postgres/**/*",
  ],
}
```

**ESM scoping is required, not optional.** `templates/` and `lib/` each need their own
`package.json` containing `{"type": "module"}` (root `package.json` stays CommonJS — untouched,
so `next.config.js`/build scripts/webpack are unaffected). Without this, whether a native
`import()`/`require()` of a `.ts` file works depends on the Node runtime's own ESM-vs-CJS
auto-detection — which is **version-dependent**: some Node versions silently reparse an
ambiguous file as ESM, others hard-fail with `Failed to load the ES module ... set "type":
"module"`. This is exactly why a provider or `loadTemplateSchema()` call can work on `next dev`
locally and 500/silently-empty on Vercel — don't diagnose that class of bug as a code issue
before checking these two `package.json` files exist and are unmodified.

## Provider Interface (Strict)
```typescript
export const provider = {
  name: string;
  description: string;
  async execute(context: any): Promise<any>;
}
```
NOT: default/function/class exports.

## Plugin Interface (Strict)
```typescript
export const plugin = {
  name: string;
  description: string;
  trigger: "onMount";
  async execute(context: any): Promise<any>;
}
```
NOT: default/function/class exports. Opt-in via manifest `"plugins": ["name"]` — templates that omit the field run no plugin logic. Loaded from `templates/[id]/plugins/*.ts` the same way providers are (`nativeImport`, `.ts`/`.js`/`.mjs` fallback). `execute()` returns a partial `{ [fieldKey]: value }` object merged into the form's initial values on mount (`GET /api/templates/[id]/plugins/prefill`); a user-entered value always wins over a prefilled one.

**Extensible trigger set:** `trigger: "onMount"` is the only value today, but the field exists so triggers like `"onFieldChange"` or `"onStepEnter"` can be added later without changing the loader contract.

## Handlebars (Simple)
- `{{variable}}`, `{{object.property}}`
- `{{#each array}}...{{/each}}`
- `{{#if condition}}...{{/if}}`
- Generic helpers (registered in `lib/engine/renderer/handlebars-engine.ts`): `{{add a b}}`, `{{#times n}}...{{/times}}`, `(limit list n)`.
Helpers must stay generic (math, loops, lists), never about one template's data. Simple display logic belongs in the component with a helper, not in a provider.

## AI Integration
- Prompts in `/templates/[id]/prompts/` as `.md`
- **Always request JSON:** `Return ONLY this JSON: {...}\n\nOutput format: Valid JSON only.`
- Use Sonnet, max_tokens ≤ 1000, parse + handle errors

## Database (Tier 1 + 2)
**Tier 1 (engine):** `lib/db/schema.ts` → `proposals` table. `lib/db/client.ts` → lazy Drizzle client. Migrations: `npm run db:generate && npm run db:migrate`

**Tier 2 (templates):** `templates/[id]/db/schema.ts` → template tables under `pgSchema("tmpl_<id>")`. Runtime discovery via `loadTemplateSchema()`. Migrations: `npx drizzle-kit generate|migrate --config=templates/<id>/db/drizzle.config.ts`

**Generic CRUD:** `/api/templates/[id]/data/[table]` works for any table (runtime introspection). No per-table routes needed.

**Cross-boundary imports:** Templates use relative `.ts` imports (Node native TS, no webpack — see ESM scoping note above). Engine uses `@/` paths. Template `db/client.ts` = one-line shim: `export { getDb } from "../../../lib/db/client.ts";`

## PDF Export (Server-side Puppeteer)
- Route: `GET /api/proposals/[id]/pdf` (runtime: `"nodejs"`)
- Navigate to `/api/proposals/[id]` (not `setContent()`) so assets resolve
- Print: `page.pdf({ printBackground: true, preferCSSPageSize: true })`
- Launch: `args: ["--no-sandbox", "--disable-setuid-sandbox"]`
- Return: `application/pdf` + `content-disposition: attachment`
- ❌ No client-side PDF libs
- ⚠️ Serverless: use `@sparticuz/chromium` + `puppeteer-core`

## Code Quality
- TypeScript strict, no `any`
- Single responsibility
- Try-catch + meaningful errors
- Minimal logging (dev-friendly)

## Template Files Structure
```
templates/[id]/
  db/schema.ts        (Drizzle tables + pgSchema export)
  db/client.ts        (one-line shim to engine client)
  providers/          (discover at runtime via nativeImport)
    hotels.ts
    activities.ts
  plugins/            (opt-in, listed in manifest "plugins")
    prefill-x.ts
  forms/
    client.json
    event.json
    selections.json
  components/
    */component.html  (Tailwind + CSS vars)
  prompts/
    *.md              (request JSON output)
  i18n/               (multi-language templates: manifest `languages`)
    fr.json           (static slide text → `{{t.component.key}}`)
    en.json
```

## Languages (One Template, Many Languages)
- Never copy a template to make a language version. List languages in the manifest (`lang` = default, `languages` = all) and put static slide text in `i18n/<lang>.json`.
- The proposal's language is the `proposals.lang` column (null = template default). Reserved context keys, injected at build/render and never saved in `context`: `lang` (language code, for plugins/providers/prompts) and `t` (dictionary). Engine code in `lib/engine/i18n/language.ts`; it never reads dictionary keys.
- Templates translate upstream data themselves via `context.lang`.

## Hidden Templates
Folder templates (`manifest.json`) are hidden from the home page and `list_templates` by `FOLDER_TEMPLATES_HIDDEN` (`lib/features.ts`). They still load by id: existing proposals, their history and statistics, and direct links keep working. Never delete them for being hidden.

## MCP Server (Claude connector)
`/api/mcp` (`app/api/mcp/route.ts`) is a stateless Streamable HTTP MCP server; tools live in `lib/mcp/server.ts`.
- Tools stay **agnostic**, like the rest of the engine: they take a `templateId` and values keyed by form field `key`, and Claude learns the keys from `get_template_form`. Never add a tool that knows about one template.
- Template-specific know-how for Claude (questions to ask, writing rules) lives in the template's optional `claude-guide.md`; `get_template_form` returns it as `guide`, untouched.
- Tools call engine functions directly (`generatePresentation`, `renderFromContext`, `runPlugins`, the proposal store), not the app's own `/api/*` routes.
- Auth, two ways, both signed with `MCP_TOKEN_SECRET` (no fallback: unset = endpoint off; rotating it revokes everything):
  - **OAuth 2.1** for Claude custom connectors (`lib/mcp/oauth.ts`): discovery at `/.well-known/oauth-protected-resource[/api/mcp]` and `/.well-known/oauth-authorization-server` (rewrites in `next.config.js` → `app/api/oauth/metadata/*`), dynamic registration `POST /api/oauth/register`, approval page `/oauth/authorize` (login via `?next=`), `POST /api/oauth/token` (PKCE S256, rotating refresh tokens). **Stateless — no tables**: client ids, codes, refresh tokens and consent tickets are signed payloads, each kind with its own derived key.
  - **Personal tokens** from Settings → Connect Claude (`POST /api/admin/mcp-token`), 90 days, for Claude Code.
- `update_proposal` re-renders from the template, which discards visual-editor edits, so it refuses value/language changes without `rebuild: true`. Single-file templates keep everything done by hand (`handEditsAreKept`), so they need no `rebuild`.
- Saving a proposal passes the `updatedAt` it was read with (`updateProposal(…, unchangedSince)`): the Edit page and an AI can work on the same proposal without erasing each other's changes.

## Templates Repo (Git Submodule)
`templates/` is a git submodule pointing at the private repo `ali-r2005/proposalos-templates`. It is **not** tracked by this repo, which only stores a pointer to one templates commit.
- Template changes are committed **inside** `templates/` (its own repo) and pushed there.
- Then commit the updated pointer here (`git add templates`), or the deployed app keeps the old templates.
- Fresh clones need `git clone --recurse-submodules` (or `git submodule update --init`).
- Vercel fetches the submodule in its Install Command with a `GITHUB_TOKEN` env var.
- How to build a template: `docs/creating-a-template.md` (for people) and `.claude/skills/proposal-template/` (for Claude). Both stay in this repo because they describe the engine's contract: update them in the same commit when that contract changes.

## Agnostic Test
**If swapping template IDs breaks engine code → violation.**
- Don't inspect key names
- Don't hardcode concepts
- Reuse generic patterns (ContextEditor, provider interface, CRUD routes)

## Quick Checklist
- [ ] Engine is 100% agnostic?
- [ ] Forms load from 3 JSON files?
- [ ] No inline styles/hardcoded colors?
- [ ] Providers: `export const provider`?
- [ ] Templates use relative `.ts` imports?
- [ ] serverExternalPackages updated?
- [ ] `templates/package.json` and `lib/package.json` (`{"type":"module"}`) still present?
- [ ] No `fetch` in engine code (templates' external-API providers/plugins are the one exception), no auth libs, no client PDF libs?