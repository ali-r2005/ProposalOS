import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/context";
import { overviewStats } from "@/lib/proposal-stats";
import { toErrorResponse } from "@/lib/utils/error-handler";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * GET /api/stats?templateId=&days= — reading statistics of share links
 * (client visits only). `days` limits to recent visits; omit it for all time.
 */
export async function GET(request: Request) {
  try {
    requireAuth(request);
    const { searchParams } = new URL(request.url);
    const templateId = searchParams.get("templateId") || undefined;
    const days = Math.trunc(Number(searchParams.get("days")));
    const since = days > 0 ? new Date(Date.now() - Math.min(days, 3650) * DAY_MS) : undefined;
    return NextResponse.json(await overviewStats({ templateId, since }));
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
