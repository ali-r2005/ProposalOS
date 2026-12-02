import { NextResponse } from "next/server";
import { createVersion, MAX_VERSION_NOTE, versionAuthor } from "@/lib/proposal-versions";
import { requireAuth } from "@/lib/auth/context";
import { shareLinkUrl } from "@/lib/share/link";
import { toErrorResponse } from "@/lib/utils/error-handler";

const MIN_TTL_HOURS = 1;
const MAX_TTL_DAYS = 90;

/**
 * POST /api/proposals/[id]/share — body `{ ttlDays, note? }`. Saves the
 * proposal as a new version (or reuses the last one when nothing changed) and
 * mints a signed public link to that version, expiring after `ttlDays`.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const { userId } = requireAuth(request);

    const body = await request.json().catch(() => ({}));
    const ttlDays = Number(body?.ttlDays);
    if (!Number.isFinite(ttlDays) || ttlDays * 24 < MIN_TTL_HOURS || ttlDays > MAX_TTL_DAYS) {
      return NextResponse.json(
        { error: `ttlDays must be between ${MIN_TTL_HOURS / 24} and ${MAX_TTL_DAYS}` },
        { status: 400 }
      );
    }
    const note = body?.note;
    if (note !== undefined && note !== null && (typeof note !== "string" || note.length > MAX_VERSION_NOTE)) {
      return NextResponse.json({ error: `note must be text of at most ${MAX_VERSION_NOTE} characters` }, { status: 400 });
    }

    const version = await createVersion(id, await versionAuthor(userId), note);
    if (!version) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }

    const expiresAt = Date.now() + ttlDays * 24 * 60 * 60 * 1000;
    // Views are credited to the CRM deal stored in the proposal's context
    // (see the integrations' onProposalView), so the link carries no deal id.
    const url = shareLinkUrl(new URL(request.url).origin, id, expiresAt, version.id);

    return NextResponse.json({ url, expiresAt, version: { id: version.id, number: version.number, created: version.created } });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
