import { NextResponse } from "next/server";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { loadProvider } from "@/lib/providers/provider-loader";
import { requireAuth } from "@/lib/auth/context";
import { toErrorResponse } from "@/lib/utils/error-handler";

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
    const template = await loadTemplate(id);
    const source = template.inline?.prefill?.source;
    const listing = source ? (await loadProvider(template, source)).records : undefined;
    if (!listing) return NextResponse.json({ records: null });
    return NextResponse.json({ param: listing.param, label: listing.label, records: await listing.list() });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
