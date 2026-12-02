import { NextResponse } from "next/server";
import { restoreVersion } from "@/lib/proposal-versions";
import { requireAuth } from "@/lib/auth/context";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * POST /api/proposals/[id]/versions/[versionId]/restore — replaces the
 * proposal's current draft with this version. Versions never change, so the
 * one restored (and every other one) stays in the history.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  const { id, versionId } = await params;
  try {
    requireAuth(request);
    const version = await restoreVersion(id, versionId);
    if (!version) return NextResponse.json({ error: "Version not found" }, { status: 404 });
    return NextResponse.json({ restored: { id: version.id, number: version.number } });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
