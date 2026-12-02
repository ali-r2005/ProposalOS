import { NextResponse } from "next/server";
import { getProposalMeta, updateProposalMeta } from "@/lib/proposal-store";
import { requireAuth } from "@/lib/auth/context";
import { toErrorResponse } from "@/lib/utils/error-handler";

/**
 * GET /api/proposals/[id]/meta — proposal metadata without the html/context
 * payload. The sibling `[id]` route returns the rendered document itself, so
 * it has nowhere to carry a title; the editor headers need just the name.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    requireAuth(request);

    const proposal = await getProposalMeta(id);
    if (!proposal) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }

    return NextResponse.json({ proposal });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/** Longest name a proposal can have (it shows in headers and lists). */
const MAX_TITLE_LENGTH = 200;

/**
 * PATCH /api/proposals/[id]/meta — rename a proposal. Body: `{ title }`.
 * An empty title clears the name (the proposal shows as "Untitled — date").
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    requireAuth(request);

    const body = (await request.json().catch(() => null)) as { title?: unknown } | null;
    if (!body || (typeof body.title !== "string" && body.title !== null)) {
      return NextResponse.json({ error: "title must be a string" }, { status: 400 });
    }
    const title = (body.title ?? "").trim();
    if (title.length > MAX_TITLE_LENGTH) {
      return NextResponse.json({ error: `title is longer than ${MAX_TITLE_LENGTH} characters` }, { status: 400 });
    }

    const found = await updateProposalMeta(id, { title: title || null });
    if (!found) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }

    const proposal = await getProposalMeta(id);
    return NextResponse.json({ proposal });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
