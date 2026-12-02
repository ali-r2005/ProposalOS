import { NextResponse } from "next/server";
import { getProposalMeta } from "@/lib/proposal-store";
import { listVersions } from "@/lib/proposal-versions";
import { requireAuth } from "@/lib/auth/context";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * GET /api/proposals/[id]/versions — every version shared of this proposal,
 * newest first, with its client visits. A version's slides are served by
 * GET /api/proposals/[id]?v=<versionId>.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    requireAuth(request);
    if (!(await getProposalMeta(id))) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }
    return NextResponse.json({ versions: await listVersions(id) });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
