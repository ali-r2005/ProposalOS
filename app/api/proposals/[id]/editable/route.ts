import { NextResponse } from "next/server";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { renderFromContext } from "@/lib/engine/core/pipeline";
import { getProposal } from "@/lib/proposal-store";
import { requireAuth, requireAuthForDocument } from "@/lib/auth/context";
import { withoutLanguage } from "@/lib/engine/i18n/language";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * GET /api/proposals/[id]/editable — the slides for the Edit page, as an HTML
 * document. A single-file template is drawn from the saved values with its texts
 * marked, so they can be typed on; any other proposal is returned as saved.
 * Nothing is saved, and the marks never reach a client.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { respond } = await requireAuthForDocument(request);
    const { id } = await params;
    const proposal = await getProposal(id);
    if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    const template = await loadTemplate(proposal.templateId);
    const html = template.inline
      ? (await renderFromContext(template, proposal.context, proposal.lang, { editable: true })).html
      : proposal.html;
    return respond(
      new NextResponse(html, {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      })
    );
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * POST /api/proposals/[id]/editable — the same slides, drawn from the values
 * sent (`{ context }`) instead of the saved ones. Nothing is saved: it shows
 * the changes only the engine can draw, such as a photo where there was none.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireAuth(request);
    const { id } = await params;
    const proposal = await getProposal(id);
    if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    const body = (await request.json()) as { context?: Record<string, unknown> };
    if (!body.context || typeof body.context !== "object" || Array.isArray(body.context)) {
      return NextResponse.json({ error: "Body must be `{ context: {...} }`" }, { status: 400 });
    }
    const template = await loadTemplate(proposal.templateId);
    const { html } = await renderFromContext(template, withoutLanguage(body.context), proposal.lang, { editable: true });
    return NextResponse.json({ html });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
