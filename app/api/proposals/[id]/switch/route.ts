import { NextResponse } from "next/server";
import { getProposal, updateProposal } from "@/lib/proposal-store";
import { requireAuth } from "@/lib/auth/context";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { renderFromContext } from "@/lib/engine/core/pipeline";
import { buildContext } from "@/lib/engine/core/context-builder";
import { withoutLanguage } from "@/lib/engine/i18n/language";
import type { LoadedTemplate, TemplateSwitch } from "@/lib/engine/types";
import { toErrorResponse } from "@/lib/utils/error-handler";

/** The template's switch (manifest `switch`), when it is well formed. */
function switchOf(template: LoadedTemplate): TemplateSwitch | null {
  const declared = template.manifest.switch;
  if (!declared || typeof declared.key !== "string" || !declared.key || !Array.isArray(declared.options)) return null;
  const options = declared.options.filter(
    (o) => o && typeof o.value === "string" && o.value && typeof o.label === "string"
  );
  return options.length ? { key: declared.key, label: declared.label ?? declared.key, options } : null;
}

/**
 * GET /api/proposals/[id]/switch — the switch the proposal page shows:
 * `{ switch: { key, label, options: [{ label, value }], value } }`, or
 * `{ switch: null }` when the template declares none. `value` is the saved
 * value, else the first option.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    requireAuth(request);
    const proposal = await getProposal(id);
    if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    const field = switchOf(await loadTemplate(proposal.templateId));
    if (!field) return NextResponse.json({ switch: null });
    const saved = proposal.context[field.key];
    const value = field.options.some((o) => o.value === saved) ? String(saved) : field.options[0].value;
    return NextResponse.json({
      switch: { key: field.key, label: field.label, options: field.options, value },
    });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * PUT /api/proposals/[id]/switch — body `{ value }`: saves the switch's
 * value and rebuilds the slides the way an edit does (the template's sources
 * run again when it sets `recomputeOnEdit`). Slide edits made by hand are
 * replaced, as with any edit.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    requireAuth(request);
    const proposal = await getProposal(id);
    if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });

    const template = await loadTemplate(proposal.templateId);
    const field = switchOf(template);
    if (!field) {
      return NextResponse.json({ error: "This template has no switch" }, { status: 400 });
    }
    const body = (await request.json().catch(() => null)) as { value?: unknown } | null;
    const value = body?.value;
    if (typeof value !== "string" || !field.options.some((o) => o.value === value)) {
      return NextResponse.json({ error: `"${field.key}" must be one of its options` }, { status: 400 });
    }

    const edited = { ...withoutLanguage(proposal.context), [field.key]: value };
    const context = template.manifest.recomputeOnEdit
      ? await buildContext(template, edited, proposal.lang ?? undefined)
      : edited;
    const { html, slides } = await renderFromContext(template, context, proposal.lang);
    await updateProposal(id, html, context);
    return NextResponse.json({ success: true, slides, value });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
