import { NextResponse } from "next/server";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { renderFromContext } from "@/lib/engine/core/pipeline";
import { getProposal } from "@/lib/proposal-store";
import { requireAuthForDocument } from "@/lib/auth/context";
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
