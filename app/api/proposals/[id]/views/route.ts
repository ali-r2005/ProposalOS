import { after, NextResponse } from "next/server";
import { getProposal } from "@/lib/proposal-store";
import { extractTokenFromRequest, requireAuth } from "@/lib/auth/context";
import { verifyAccessToken } from "@/lib/auth/session";
import { notifyProposalView } from "@/lib/integrations/registry";
import { proposalStats } from "@/lib/proposal-stats";
import { startView, startViewSchema } from "@/lib/proposal-views";
import { getVersion } from "@/lib/proposal-versions";
import { shareParamsOf, trustedLinkRef, verifyShareParams } from "@/lib/share/link";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * A signed-in ProposalOS user (a rep checking their own link). The refresh
 * cookie outlives the 15-minute access token, so its presence counts too.
 */
function isTeamMember(request: Request): boolean {
  const token = extractTokenFromRequest(request);
  if (token && verifyAccessToken(token)) return true;
  return /(?:^|;\s*)refreshToken=/.test(request.headers.get("Cookie") ?? "");
}

/**
 * POST /api/proposals/[id]/views?expires&sig[&ref&rsig] — public. Starts a
 * reading session for a share link and returns its id. Views by the team are
 * stored as `internal` and not reported to integrations (CRM scoring).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const link = shareParamsOf(request);
    if (!verifyShareParams(id, link)) {
      return NextResponse.json({ error: "Share link is invalid or expired" }, { status: 403 });
    }
    const input = startViewSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return NextResponse.json({ error: "Invalid view" }, { status: 400 });

    const proposal = await getProposal(id);
    if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    const version = link.v ? await getVersion(id, link.v) : undefined;

    const internal = isTeamMember(request);
    const userAgent = request.headers.get("user-agent");
    const viewId = await startView(id, input.data, { internal, userAgent, versionId: version?.id ?? null });

    if (!internal) {
      // After the response: a slow CRM must not delay the page.
      after(() =>
        notifyProposalView({
          proposalId: id,
          context: proposal.context,
          linkRef: trustedLinkRef(id, link),
          userAgent,
          versionNumber: version?.number,
        })
      );
    }
    return NextResponse.json({ viewId, internal });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * GET /api/proposals/[id]/views[?version=<versionId>] — signed-in users:
 * reading statistics of this proposal, or of one of its versions.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    requireAuth(request);
    const versionId = new URL(request.url).searchParams.get("version");
    const stats = await proposalStats(id, versionId);
    if (!stats) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    return NextResponse.json(stats);
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
