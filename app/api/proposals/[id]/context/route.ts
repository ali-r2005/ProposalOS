import { NextResponse } from "next/server";
import { getProposal, updateProposal } from "@/lib/proposal-store";
import { requireAuth } from "@/lib/auth/context";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { renderFromContext } from "@/lib/engine/core/pipeline";
import { buildContext } from "@/lib/engine/core/context-builder";
import { resolveLanguage, withoutLanguage } from "@/lib/engine/i18n/language";
import { loadForms } from "@/lib/forms/form-generator";
import { pictureFields } from "@/lib/engine/simple/slide-text";
import { withPictureFields } from "@/lib/forms/slide-pictures";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * GET /api/proposals/[id]/context — return the merged context object that
 * produced this proposal, so the editor can load it for hand-editing.
 * `recompute` tells the editor that saving recomputes the template's values
 * (manifest `recomputeOnEdit`); `formKeys` are the keys typed in the form, the
 * rest being computed by the template.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    requireAuth(request);
    const proposal = await getProposal(id);
    if (!proposal) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }
    const template = await loadTemplate(proposal.templateId);
    const saved = await loadForms(template).catch(() => []);
    const pictures = pictureFields(template);
    const forms = saved.map((group) => ({ ...group, fields: withPictureFields(group.fields, pictures) }));
    return NextResponse.json({
      context: proposal.context,
      updatedAt: proposal.updatedAt,
      templateId: proposal.templateId,
      recompute: template.manifest.recomputeOnEdit === true,
      formKeys: forms.flatMap((group) => group.fields.map((field) => field.key)),
      // A single-file template has no computed values: its form is the whole
      // proposal, so the editor can show the form's own names and steps.
      form: template.inline
        ? { groups: forms, templateName: template.manifest.name, lang: resolveLanguage(template.manifest, proposal.lang) }
        : null,
    });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * PUT /api/proposals/[id]/context — accept an edited context object, re-render
 * the presentation from it and persist the refreshed html so the preview/PDF
 * routes pick it up immediately. Providers/AI are not re-run, so hand edits to
 * computed values survive — unless the template sets `recomputeOnEdit`, in
 * which case its sources run again on the edited values.
 *
 * `updatedAt` is the one the values were read with. When the proposal was saved
 * since (another tab, an AI), nothing is written and the answer is a 409: the
 * editor then reads it again and adds its own changes.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  try {
    requireAuth(request);
    const proposal = await getProposal(id);
    if (!proposal) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }

    const body = (await request.json()) as { context?: Record<string, unknown>; updatedAt?: string };
    if (!body.context || typeof body.context !== "object" || Array.isArray(body.context)) {
      return NextResponse.json({ error: "Body must be `{ context: {...} }`" }, { status: 400 });
    }

    const changedMeanwhile = () =>
      NextResponse.json({ success: false, changed: true, error: "The proposal was changed elsewhere" }, { status: 409 });
    if (body.updatedAt !== undefined && body.updatedAt !== proposal.updatedAt.toISOString()) return changedMeanwhile();

    const template = await loadTemplate(proposal.templateId);
    // `lang`/`t` are engine-owned; never let an edited context smuggle them in.
    const edited = withoutLanguage(body.context);
    const context = template.manifest.recomputeOnEdit
      ? await buildContext(template, edited, proposal.lang ?? undefined)
      : edited;
    const { html, slides } = await renderFromContext(template, context, proposal.lang);
    const updatedAt = await updateProposal(id, html, context, body.updatedAt === undefined ? undefined : proposal.updatedAt);
    if (!updatedAt) return changedMeanwhile();

    return NextResponse.json({ success: true, slides, updatedAt });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
