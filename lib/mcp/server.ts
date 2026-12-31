import { promises as fs } from "fs";
import path from "path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { listTemplates, loadTemplate } from "@/lib/engine/core/template-loader";
import { generatePresentation, renderFromContext } from "@/lib/engine/core/pipeline";
import { buildContext } from "@/lib/engine/core/context-builder";
import { resolveLanguage, templateLanguages, withoutLanguage } from "@/lib/engine/i18n/language";
import { loadForms } from "@/lib/forms/form-generator";
import { validateFormInput } from "@/lib/forms/form-validator";
import { loadPlugin, runPlugins } from "@/lib/plugins/plugin-loader";
import { runProvider } from "@/lib/providers/provider-loader";
import { slidePictures } from "@/lib/engine/renderer/slide-pictures";
import { fixedTexts, withFixedTexts } from "@/lib/engine/simple/slide-text";
import { EDITED_KEY, editedKeys } from "@/lib/forms/value-origin";
import { sampleValues } from "@/lib/engine/simple/check";
import {
  readTemplateSource,
  saveTemplate,
  sourceFields,
  templateBuildingBlocks,
} from "@/lib/engine/simple/authoring";
import { TEMPLATE_GUIDE } from "@/lib/engine/simple/guide";
import { shareLinkUrl } from "@/lib/share/link";
import { notifyTemplateSaved } from "@/lib/integrations/registry";
import { createVersion } from "@/lib/proposal-versions";
import {
  getProposal,
  getProposalMeta,
  listProposals,
  saveProposal,
  updateProposal,
  updateProposalMeta,
} from "@/lib/proposal-store";
import type { AuthUser } from "@/lib/auth/session";
import type { FormField, FormGroup, LoadedTemplate } from "@/lib/engine/types";
import { VISUAL_EDITOR_ENABLED } from "@/lib/features";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * The ProposalOS MCP server: generic tools over the engine, so Claude can
 * create and change proposals for any template. Nothing here knows what a
 * template is about. Claude learns each template's fields from its form JSON
 * (get_template_form) and passes values back by field `key`.
 *
 * A new server is built per HTTP request (stateless transport), which is
 * what Vercel's serverless functions need.
 */

const SERVER_INSTRUCTIONS = `ProposalOS generates presentation proposals from templates.
Typical flow: list_templates → get_template_form (learn the field keys) → optionally prefill_form (e.g. from a CRM record) → ask the user for missing required values → create_proposal.
When get_template_form returns a "guide", it is the template team's instructions for Claude (questions to ask, how to write the creative fields): follow it.
To change a proposal: get_proposal → update_proposal, on the same proposal. Unless get_proposal says handEditsAreKept: true, changing values discards layout changes made by hand on the slides, so tell the user before doing it.
Values are keyed by the form field "key". Image fields take image URLs.
prefill_form can also return "keep": the keys of values that are not form fields but link the proposal to the record it came from. Always pass those values to create_proposal, unchanged, with the others.
Always give the user the links returned by create_proposal / update_proposal.
To make a new template or change one, call get_template_guide first and follow it.`;

const EMBEDDED_PREFIX = "[embedded file";
const MAX_INLINE_STRING = 300;
const SHARE_TTL_MAX_DAYS = 90;
/** Times an update starts again because the proposal was saved meanwhile. */
const UPDATE_ATTEMPTS = 4;
/** Slides pictured in one preview_template call. */
const PREVIEW_SLIDES_MAX = 6;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function ok(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function fail(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Run a tool body and turn any thrown error into an MCP tool error. */
async function guarded(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    return fail(toErrorResponse(error).message);
  }
}

/**
 * Uploaded files are stored inside the context as data URIs, which can be
 * megabytes. Replace them with a short marker before showing a context to
 * Claude, so a proposal fits in the conversation.
 */
function compact(value: unknown): Json {
  if (typeof value === "string") {
    if (value.startsWith("data:") && value.length > MAX_INLINE_STRING) {
      return `${EMBEDDED_PREFIX}, ~${Math.round(value.length / 1365)} KB — unchanged unless you replace it]`;
    }
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.map(compact);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, compact(v)]));
  }
  return null;
}

/** True when a value (or anything inside it) is a compact() marker sent back by mistake. */
function containsMarker(value: unknown): boolean {
  if (typeof value === "string") return value.startsWith(EMBEDDED_PREFIX);
  if (Array.isArray(value)) return value.some(containsMarker);
  if (value && typeof value === "object") return Object.values(value).some(containsMarker);
  return false;
}

/** Field description for Claude: the form JSON minus UI-only details. */
function describeField(field: FormField): Record<string, unknown> {
  return {
    key: field.key,
    type: field.type,
    label: field.label,
    required: field.required,
    ...(field.placeholder ? { placeholder: field.placeholder } : {}),
    ...(field.instructions ? { instructions: field.instructions } : {}),
    ...(field.options ? { options: field.options } : {}),
    ...(field.optionsFrom ? { optionsFrom: "dynamic — call get_field_options" } : {}),
    ...(field.min !== undefined ? { min: field.min } : {}),
    ...(field.max !== undefined ? { max: field.max } : {}),
    ...(field.itemFields ? { itemFields: field.itemFields.map(describeField) } : {}),
  };
}

function allFields(groups: FormGroup[]): FormField[] {
  return groups.flatMap((g) => g.fields.flatMap((f) => [f, ...(f.itemFields ?? [])]));
}

function formKeys(groups: FormGroup[]): Set<string> {
  return new Set(groups.flatMap((g) => g.fields.map((f) => f.key)));
}

/** Values that are no form field: what a prefill plugin adds to remember the
 *  record it read. They have to be saved with the proposal, or its link to
 *  that record is lost. */
function keysOutsideForm(groups: FormGroup[], values: Record<string, unknown>): string[] {
  const keys = formKeys(groups);
  return Object.keys(values).filter((key) => !keys.has(key));
}

const NOT_LINKED_WARNING =
  'This proposal is not linked to any record. If its values came from a record (prefill_form), link it now: call update_proposal with the values that prefill_form listed in "keep" as changes, mode "rerender" and rebuild: true (safe here, nobody has edited the new slides yet). If it was made without a record, ignore this.';

/** A template's optional guide for Claude (`claude-guide.md` in its folder),
 *  passed through as written: the engine never reads its content. */
const GUIDE_FILE = "claude-guide.md";

async function templateGuide(template: LoadedTemplate): Promise<string | null> {
  if (template.inline) return template.inline.guide?.trim() || null;
  try {
    const guide = await fs.readFile(path.join(template.paths.root, GUIDE_FILE), "utf-8");
    return guide.trim() || null;
  } catch {
    return null; // No guide: the form's labels are the only instructions.
  }
}

async function pluginDescriptions(template: LoadedTemplate): Promise<Array<{ name: string; description: string }>> {
  const result: Array<{ name: string; description: string }> = [];
  for (const name of template.manifest.plugins ?? []) {
    try {
      const plugin = await loadPlugin(template, name);
      result.push({ name: plugin.name, description: plugin.description });
    } catch {
      // A broken plugin is reported when it runs; just leave it out here.
    }
  }
  return result;
}

function links(origin: string, proposalId: string): Record<string, string> {
  return {
    open: `${origin}/proposal/${proposalId}`,
    editValues: `${origin}/proposal/${proposalId}/edit`,
    ...(VISUAL_EDITOR_ENABLED ? { visualEditor: `${origin}/proposal/${proposalId}/design` } : {}),
    pdf: `${origin}/api/proposals/${proposalId}/pdf`,
  };
}

function validationMessage(missing: string[], invalid: string[]): string {
  const parts: string[] = [];
  if (missing.length) parts.push(`Missing required fields: ${missing.join(", ")}`);
  if (invalid.length) parts.push(`Too many selections: ${invalid.join(", ")}`);
  return parts.join(". ");
}

const valuesSchema = z
  .record(z.unknown())
  .describe("Field values keyed by the form field `key`, as returned by get_template_form, plus the values prefill_form lists in \"keep\".");

export function createMcpServer(origin: string, user: AuthUser): McpServer {
  const server = new McpServer(
    { name: "proposalos", version: "1.0.0" },
    { instructions: SERVER_INSTRUCTIONS }
  );

  server.registerTool(
    "list_templates",
    {
      title: "List templates",
      description: "List the proposal templates available in ProposalOS, with their content languages.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      guarded(async () => {
        const manifests = (await listTemplates()).filter((m) => !m.hidden);
        return ok(
          manifests.map((m) => ({
            id: m.id,
            name: m.name,
            description: m.description,
            defaultLanguage: m.lang,
            languages: templateLanguages(m),
          }))
        );
      })
  );

  server.registerTool(
    "get_template_form",
    {
      title: "Get a template's form",
      description:
        "Return the form steps and fields of a template (key, type, label, required, options), its languages, its prefill plugins and, when the template has one, its guide for Claude. Call this before create_proposal to know which keys to fill, and follow the guide.",
      inputSchema: { templateId: z.string().describe("Template id from list_templates") },
      annotations: { readOnlyHint: true },
    },
    ({ templateId }) =>
      guarded(async () => {
        const template = await loadTemplate(templateId);
        const groups = await loadForms(template);
        const guide = await templateGuide(template);
        return ok({
          templateId,
          ...(guide ? { guide } : {}),
          defaultLanguage: template.manifest.lang,
          languages: templateLanguages(template.manifest),
          steps: groups.map((g) => ({
            id: g.id,
            title: g.title,
            ...(g.description ? { description: g.description } : {}),
            fields: g.fields.map(describeField),
          })),
          prefillPlugins: await pluginDescriptions(template),
        });
      })
  );

  server.registerTool(
    "get_field_options",
    {
      title: "Get options for a dynamic field",
      description:
        "Fetch the choices for a field whose options are loaded dynamically (optionsFrom). Pass the values entered so far, since some option lists depend on them.",
      inputSchema: {
        templateId: z.string(),
        fieldKey: z.string().describe("The field's `key`"),
        values: valuesSchema.optional(),
        lang: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ templateId, fieldKey, values, lang, limit, offset }) =>
      guarded(async () => {
        const template = await loadTemplate(templateId);
        const field = allFields(await loadForms(template)).find((f) => f.key === fieldKey);
        if (!field) return fail(`Template "${templateId}" has no field "${fieldKey}"`);
        const source = field.optionsFrom;
        if (!source) return ok({ fieldKey, options: field.options ?? [] });

        const result = await runProvider(template, source.provider, {
          ...(values ?? {}),
          lang: resolveLanguage(template.manifest, lang),
          limit: limit ?? 50,
          offset: offset ?? 0,
        });
        const rows = Array.isArray(result[source.collection]) ? (result[source.collection] as Record<string, unknown>[]) : [];
        const valueKey = source.valueKey ?? "id";
        const labelKey = source.labelKey ?? "name";
        return ok({
          fieldKey,
          total: typeof result.total === "number" ? result.total : rows.length,
          options: rows.map((r) => ({ value: String(r[valueKey]), label: String(r[labelKey] ?? r[valueKey]) })),
        });
      })
  );

  server.registerTool(
    "prefill_form",
    {
      title: "Prefill form values",
      description:
        "Run the template's prefill plugins (listed by get_template_form, e.g. reading a CRM record) and return the values they found. Nothing is saved; use the values in create_proposal, including the ones listed in \"keep\", unchanged: they link the proposal to its record. The parameters each plugin expects are given in its description (for example { \"deal\": \"<CRM deal id>\" }).",
      inputSchema: {
        templateId: z.string(),
        params: z.record(z.string()).describe("Parameters for the plugins, e.g. { \"deal\": \"CRM-DEAL-0042\" }"),
        lang: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ templateId, params, lang }) =>
      guarded(async () => {
        const template = await loadTemplate(templateId);
        const values = await runPlugins(template, "onMount", {
          ...params,
          lang: resolveLanguage(template.manifest, lang),
        });
        const keep = keysOutsideForm(await loadForms(template), values);
        return ok({
          values: compact(values),
          ...(keep.length ? { keep } : {}),
          note: Object.keys(values).length
            ? `Show these to the user and ask for any missing required fields before creating the proposal.${
                keep.length ? ' Also pass the values listed in "keep" to create_proposal, unchanged: without them the proposal is not linked to its record.' : ""
              }`
            : "The plugins returned nothing: check the parameters, or the template has no prefill plugins.",
        });
      })
  );

  server.registerTool(
    "create_proposal",
    {
      title: "Create a proposal",
      description:
        "Generate a new proposal from a template and save it. Returns its id and links (open, edit values, PDF).",
      inputSchema: {
        templateId: z.string(),
        values: valuesSchema,
        title: z.string().optional().describe("Name shown in the proposal history"),
        lang: z.string().optional().describe("One of the template's languages; default when omitted"),
      },
    },
    ({ templateId, values, title, lang }) =>
      guarded(async () => {
        const template = await loadTemplate(templateId);
        const groups = await loadForms(template).catch((): FormGroup[] => []);
        const validation = validateFormInput(groups, values);
        if (!validation.valid) return fail(validationMessage(validation.missing, validation.invalid));

        const result = await generatePresentation(templateId, values, lang);
        const name = title?.trim() || undefined;
        const unlinked =
          (template.manifest.plugins ?? []).length > 0 && keysOutsideForm(groups, values).length === 0;
        await saveProposal(result.proposalId, templateId, result.html, result.context, name, result.lang);
        return ok({
          proposalId: result.proposalId,
          title: name ?? null,
          lang: result.lang,
          slides: result.slides,
          createdBy: user.email,
          links: links(origin, result.proposalId),
          ...(unlinked ? { warning: NOT_LINKED_WARNING } : {}),
        });
      })
  );

  server.registerTool(
    "list_proposals",
    {
      title: "List proposals",
      description: "List saved proposals, most recently changed first. Optionally filter by template or by text in the title.",
      inputSchema: {
        templateId: z.string().optional(),
        search: z.string().optional().describe("Case-insensitive text to find in the title"),
        limit: z.number().int().min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ templateId, search, limit, offset }) =>
      guarded(async () => {
        const needle = search?.trim().toLowerCase();
        // Title search scans a wider page, then trims to `limit`.
        const { rows, total } = await listProposals({
          templateId,
          limit: needle ? 500 : limit ?? 25,
          offset: needle ? 0 : offset ?? 0,
        });
        const matches = needle ? rows.filter((r) => (r.title ?? "").toLowerCase().includes(needle)) : rows;
        const page = needle ? matches.slice(offset ?? 0, (offset ?? 0) + (limit ?? 25)) : matches;
        return ok({
          total: needle ? matches.length : total,
          proposals: page.map((r) => ({
            id: r.id,
            title: r.title,
            templateId: r.templateId,
            lang: r.lang,
            updatedAt: r.updatedAt,
            link: `${origin}/proposal/${r.id}`,
          })),
        });
      })
  );

  server.registerTool(
    "get_proposal",
    {
      title: "Get a proposal",
      description:
        "Return a proposal's title, template, language, links, its current form values (keyed by field key) and, when they can be changed, the fixed texts of its slides (slideTexts). A proposal's id is also the last part of its link. Set includeComputed to also see the values computed by the template (providers/AI).",
      inputSchema: {
        proposalId: z.string(),
        includeComputed: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ proposalId, includeComputed }) =>
      guarded(async () => {
        const [meta, proposal] = await Promise.all([getProposalMeta(proposalId), getProposal(proposalId)]);
        if (!meta || !proposal) return fail(`Proposal "${proposalId}" not found`);

        const template = await loadTemplate(proposal.templateId);
        const keys = formKeys(await loadForms(template).catch((): FormGroup[] => []));
        const entries = Object.entries(proposal.context);
        const values = Object.fromEntries(entries.filter(([k]) => keys.has(k)));
        const computed = entries.filter(([k]) => !keys.has(k));

        return ok({
          id: meta.id,
          title: meta.title,
          templateId: meta.templateId,
          lang: resolveLanguage(template.manifest, meta.lang),
          updatedAt: meta.updatedAt,
          links: links(origin, meta.id),
          values: compact(values),
          handEditsAreKept: Boolean(template.inline),
          ...(template.inline ? { slideTexts: fixedTexts(template, proposal.context, resolveLanguage(template.manifest, meta.lang)) } : {}),
          ...(includeComputed
            ? { computed: compact(Object.fromEntries(computed)) }
            : { computedKeys: computed.map(([k]) => k) }),
        });
      })
  );

  server.registerTool(
    "update_proposal",
    {
      title: "Update a proposal",
      description: [
        "Change a proposal's title, language and/or values.",
        "A title-only change never touches the slides.",
        "When get_proposal says handEditsAreKept: true, just make the change: nothing done by hand is lost, and rebuild is not needed.",
        "Otherwise, changing values or the language re-renders every slide from the template, which DISCARDS layout changes made by hand on the slides: tell the user and get their OK, then pass rebuild: true.",
        "slideTexts rewords fixed texts of the slides (titles, labels) for this proposal only.",
        "mode \"rerender\" (default) applies the changes as they are and redraws the slides: AI-written text and other computed values are kept, including your own edits to them (computed keys from get_proposal with includeComputed). Use it for almost every change.",
        "mode \"regenerate\" re-runs the template's providers and AI (slower, costs an AI call, replaces AI text and any hand edits to it). Use it only when the user wants AI text rewritten or computed/fetched values recalculated from changed inputs. It is the default when the language changes, so AI text follows the new language, and for templates that recompute on edit (their slides are computed from the fields, with no AI text).",
      ].join(" "),
      inputSchema: {
        proposalId: z.string(),
        changes: valuesSchema.optional().describe("Only the keys to change; other values are kept."),
        slideTexts: z
          .record(z.string(), z.record(z.string(), z.string()))
          .optional()
          .describe("Fixed texts to reword, as { slide: { name: text } }, with the names given by get_proposal"),
        title: z.string().optional(),
        lang: z.string().optional(),
        mode: z.enum(["regenerate", "rerender"]).optional(),
        rebuild: z.boolean().optional().describe("Must be true when changes or lang are given, unless handEditsAreKept is true"),
      },
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    ({ proposalId, changes, slideTexts, title, lang, mode, rebuild }) =>
      guarded(async () => {
        const hasChanges = !!changes && Object.keys(changes).length > 0;
        const hasTexts = !!slideTexts && Object.keys(slideTexts).length > 0;
        if (hasChanges && containsMarker(changes)) {
          return fail(`A value starts with "${EMBEDDED_PREFIX}": that is a placeholder for an existing file, not a real value. Leave that key out to keep the file.`);
        }

        let slides: number | undefined;
        let nextLang: string | null = null;
        let effectiveMode: "regenerate" | "rerender" = "rerender";
        // Drawing takes a moment. When the proposal is saved in between (the
        // Edit page is open), start again from what was saved.
        for (let attempt = 1; ; attempt++) {
          const proposal = await getProposal(proposalId);
          if (!proposal) return fail(`Proposal "${proposalId}" not found`);
          const template = await loadTemplate(proposal.templateId);
          nextLang = lang !== undefined ? resolveLanguage(template.manifest, lang) : proposal.lang;
          if (!hasChanges && !hasTexts && lang === undefined) break;

          if (!template.inline && rebuild !== true) {
            return fail(
              "Not changed. Changing values or the language rebuilds all slides and discards layout changes made by hand on the slides. Ask the user, then call again with rebuild: true."
            );
          }
          const textLang = resolveLanguage(template.manifest, nextLang);
          if (hasTexts) {
            const known = template.inline ? fixedTexts(template, proposal.context, textLang) : {};
            const unknown = Object.entries(slideTexts).flatMap(([slide, texts]) =>
              Object.keys(texts).filter((key) => known[slide]?.[key] === undefined).map((key) => `${slide}.${key}`)
            );
            if (unknown.length > 0) return fail(`Not changed. No such slide text: ${unknown.join(", ")}. Use the names in slideTexts from get_proposal.`);
          }

          // Redraw by default. Regenerate when the language changes (so AI text
          // follows it) and for templates whose slides are computed from the
          // fields (manifest `recomputeOnEdit`).
          effectiveMode = mode ?? (lang !== undefined || template.manifest.recomputeOnEdit ? "regenerate" : "rerender");
          let merged = withoutLanguage({ ...proposal.context, ...(changes ?? {}) });
          if (hasChanges && EDITED_KEY in merged) {
            merged[EDITED_KEY] = editedKeys(merged).filter((key) => !(key in changes));
          }
          if (hasTexts) merged = withFixedTexts(merged, textLang, slideTexts);
          const context = effectiveMode === "regenerate" ? await buildContext(template, merged, nextLang ?? undefined) : merged;
          const rendered = await renderFromContext(template, context, nextLang);
          if (await updateProposal(proposalId, rendered.html, context, proposal.updatedAt)) {
            slides = rendered.slides;
            break;
          }
          if (attempt === UPDATE_ATTEMPTS) return fail("Not changed: somebody keeps saving this proposal right now. Try again in a moment.");
        }

        const metaPatch: { title?: string | null; lang?: string | null } = {};
        if (title !== undefined) metaPatch.title = title.trim() || null;
        if (lang !== undefined) metaPatch.lang = nextLang;
        if (Object.keys(metaPatch).length) await updateProposalMeta(proposalId, metaPatch);

        return ok({
          proposalId,
          updated: { values: hasChanges ? Object.keys(changes ?? {}) : [], slideTexts: hasTexts, title: title !== undefined, lang: lang !== undefined },
          ...(slides !== undefined ? { slides, mode: effectiveMode } : {}),
          links: links(origin, proposalId),
        });
      })
  );

  server.registerTool(
    "get_share_link",
    {
      title: "Get a public share link",
      description:
        "Create a public link to view the proposal without logging in. Anyone with the link can view it until it expires. " +
        "Sharing saves the proposal as a new version (the client keeps seeing that version even if the proposal is edited later); " +
        "pass a short note saying what changed since the last version sent.",
      inputSchema: {
        proposalId: z.string(),
        ttlDays: z.number().min(1).max(SHARE_TTL_MAX_DAYS).optional().describe("Days until the link expires (default 30)"),
        note: z.string().max(500).optional().describe("What changed since the last version sent, e.g. \"New hotel, 120 guests\""),
      },
    },
    ({ proposalId, ttlDays, note }) =>
      guarded(async () => {
        const version = await createVersion(proposalId, { id: user.id, name: user.displayName }, note);
        if (!version) return fail(`Proposal "${proposalId}" not found`);
        const expiresAt = Date.now() + (ttlDays ?? 30) * 24 * 60 * 60 * 1000;
        return ok({
          url: shareLinkUrl(origin, proposalId, expiresAt, version.id),
          expiresAt: new Date(expiresAt).toISOString(),
          version: version.number,
          newVersion: version.created,
        });
      })
  );

  registerTemplateTools(server, origin, user);
  return server;
}

/** Making templates: the guide, saving, reading back, and pictures of the slides. */
function registerTemplateTools(server: McpServer, origin: string, user: AuthUser): void {
  server.registerTool(
    "get_template_guide",
    {
      title: "How to make a template",
      description:
        "The rules for making or changing a template: the steps to follow with the person, the format, how to use any brand (your own colours and fonts, or a ready-made brand), and the names of the source values a slide can show. Call this before save_template.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    () =>
      guarded(async () => {
        const { brands, sources } = await templateBuildingBlocks();
        const existing = (await listTemplates()).filter((m) => m.source);
        // Sources live in the shared folder, reached through any template using one.
        const listed = await Promise.all(
          sources.map(async (source) => {
            const user = existing.find((m) => m.source === source);
            const fields = user ? await sourceFields(await loadTemplate(user.id), source).catch(() => null) : null;
            const names = fields?.map((field) => `${field.name}: ${field.label}`).join("\n");
            return `## Source "${source}"\n${names ?? "Its names can't be listed right now."}`;
          })
        );
        const content = [
          TEMPLATE_GUIDE,
          `## Ready-made brands\n${JSON.stringify(brands, null, 2)}`,
          ...listed,
          `## Templates you can read as an example (get_template_source)\n${existing.map((m) => `${m.id}: ${m.name}`).join("\n")}`,
        ];
        return { content: [{ type: "text", text: content.join("\n\n") }] };
      })
  );

  server.registerTool(
    "get_template_source",
    {
      title: "Read a template",
      description:
        "The full YAML of a single-file template with its version number, to change it (pass that number to save_template) or use it as an example. To undo a change, read an older version and save it again.",
      inputSchema: {
        templateId: z.string(),
        version: z.number().int().min(1).optional().describe("An older version. Omit for the one in use."),
      },
      annotations: { readOnlyHint: true },
    },
    ({ templateId, version }) =>
      guarded(async () => {
        const { definition, ...about } = await readTemplateSource(templateId, version);
        const note = about.version === null ? "Made by a developer: an example to read, it can't be changed here." : JSON.stringify(about);
        return { content: [{ type: "text", text: note }, { type: "text", text: definition }] };
      })
  );

  server.registerTool(
    "save_template",
    {
      title: "Save a template",
      description:
        "Check a template and save it, so the team can use it. Nothing is saved when there is a problem: every problem is listed, fix them and call again. After saving, look at it with preview_template.",
      inputSchema: {
        templateId: z.string().describe("Short id: lowercase letters, digits and dashes, e.g. seminaire-simple"),
        definition: z.string().describe("The whole template as one YAML document, as described by get_template_guide"),
        basedOnVersion: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Only to change an existing template, when the person asked for it: versionInUse, from get_template_source. Omit for a new template."),
      },
      // Every save adds a version, so nothing is lost.
      annotations: { destructiveHint: false },
    },
    ({ templateId, definition, basedOnVersion }) =>
      guarded(async () => {
        const result = await saveTemplate(templateId, definition, basedOnVersion, { id: user.id, name: user.displayName });
        if (!result.saved) return fail(`Not saved. Fix this and save again:\n${result.problems.map((p) => `- ${p}`).join("\n")}`);
        const name = result.template.manifest.name;
        const notTold = await notifyTemplateSaved({ templateId, name });
        return ok({
          templateId,
          name,
          version: result.version,
          ...(notTold.length
            ? { warning: `The template is saved, but could not be added to the list of templates in: ${notTold.join(", ")}. Tell the person; saving it again tries again.` }
            : {}),
          testLink: `${origin}/templates/${encodeURIComponent(templateId)}/try`,
          next: "Call preview_template and look at every slide before giving the person the test link.",
        });
      })
  );

  server.registerTool(
    "preview_template",
    {
      title: "Look at a template's slides",
      description: `Pictures of a template's slides (${PREVIEW_SLIDES_MAX} per call), filled from a real record or from the template's sample values. Nothing is saved.`,
      inputSchema: {
        templateId: z.string(),
        params: z.record(z.string()).optional().describe('The record to fill it from, e.g. { "deal": "CRM-DEAL-0042" }. Omit for the sample values.'),
        values: valuesSchema.optional().describe("Values to add, e.g. the texts you wrote."),
        lang: z.string().optional(),
        firstSlide: z.number().int().min(1).optional().describe("Slide to start from (default 1)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ templateId, params, values, lang, firstSlide }) =>
      guarded(async () => {
        const template = await loadTemplate(templateId);
        if (!template.inline) return fail(`"${templateId}" was made by a developer and can't be previewed here`);
        const language = resolveLanguage(template.manifest, lang);
        const base = params ? await runPlugins(template, "onMount", { ...params, lang: language }) : sampleValues(template);
        const { html, slides } = await renderFromContext(template, { ...base, ...(values ?? {}) }, language);
        const first = (firstSlide ?? 1) - 1;
        const indexes = Array.from({ length: PREVIEW_SLIDES_MAX }, (_, i) => first + i).filter((i) => i < slides);
        if (!indexes.length) return fail(slides ? `There are only ${slides} slides` : "No slide to show with these values");
        const pictures = await slidePictures(html, origin, indexes);
        return {
          content: [
            { type: "text", text: `Slides ${first + 1} to ${first + pictures.length} of ${slides}.` },
            ...pictures.map(({ jpeg }) => ({ type: "image" as const, data: jpeg, mimeType: "image/jpeg" })),
          ],
        };
      })
  );
}
