import { NextResponse } from "next/server";
import { recordViewProgress, viewProgressSchema } from "@/lib/proposal-views";
import { shareParamsOf, verifyShareParams } from "@/lib/share/link";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * POST /api/proposals/[id]/views/[viewId]?expires&sig — public. The public
 * page sends its cumulative reading totals here, periodically and when it is
 * hidden or closed (navigator.sendBeacon, so the body may arrive as text).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; viewId: string }> }) {
  const { id, viewId } = await params;
  try {
    if (!verifyShareParams(id, shareParamsOf(request))) {
      return NextResponse.json({ error: "Share link is invalid or expired" }, { status: 403 });
    }
    const body = await request.text();
    let json: unknown = null;
    try {
      json = JSON.parse(body);
    } catch {
      // handled below
    }
    const input = viewProgressSchema.safeParse(json);
    if (!input.success) return NextResponse.json({ error: "Invalid progress" }, { status: 400 });

    await recordViewProgress(id, viewId, input.data);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
