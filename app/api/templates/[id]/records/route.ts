import { NextResponse } from "next/server";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { presentationFromRecord, templateRecords } from "@/lib/engine/simple/from-record";
import { saveProposal } from "@/lib/proposal-store";
import { requireAuth } from "@/lib/auth/context";
import { toErrorResponse } from "@/lib/utils/error-handler";

export const runtime = "nodejs";
// POST waits for the CRM and for the AI that writes the missing texts.
export const maxDuration = 60;

/**
 * GET /api/templates/[id]/records
 *
 * The records a single-file template can be filled from, listed by its shared
 * source: `{ param, label, records: [{ id, label }] }`, or `{ records: null }`
 * when the template has no such source. `param` is the query parameter the
 * `plugins/prefill` route expects the chosen id in.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireAuth(request);
    const { id } = await params;
    const records = await templateRecords(await loadTemplate(id));
    if (!records) return NextResponse.json({ records: null });
    return NextResponse.json({ param: records.param, label: records.label, records: await records.list() });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * POST /api/templates/[id]/records — body: a page's query parameters
 *
 * Create a proposal straight from the record they name, without a form, and
 * return `{ proposalId }`. Returns `{ proposalId: null }`, with nothing saved,
 * when the template can't be filled from a record or none is named: the caller
 * then shows the form.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireAuth(request);
    const { id } = await params;
    const query = (await request.json()) as Record<string, unknown>;
    const template = await loadTemplate(id);
    const records = await templateRecords(template);
    const recordId = records && query?.[records.param];
    if (!records || typeof recordId !== "string" || !recordId) return NextResponse.json({ proposalId: null });

    const lang = typeof query.lang === "string" ? query.lang : undefined;
    const result = await presentationFromRecord(template, records, recordId, lang);
    await saveProposal(result.proposalId, id, result.html, result.context, result.title, result.lang);
    return NextResponse.json({ proposalId: result.proposalId });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
