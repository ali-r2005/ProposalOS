import { NextResponse } from "next/server";
import { getProposal, getSpeakerNotes, setSpeakerNote } from "@/lib/proposal-store";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { defaultSpeakerNotes } from "@/lib/engine/core/speaker-notes";
import { requireAuth } from "@/lib/auth/context";
import { toErrorResponse } from "@/lib/utils/error-handler";

const MAX_KEY = 300;
const MAX_NOTE = 20_000;

/**
 * GET /api/proposals/[id]/notes — the presenter's private notes,
 * `{ notes: { "<slideKey>": "text" }, defaults: { "<slideKey>": "text" } }`.
 * `notes` are the ones typed by the presenter; `defaults` come from the
 * template's `speakerNote`s and show where nothing was typed. Authenticated
 * only: the public share route never exposes them.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    requireAuth(request);
    const notes = await getSpeakerNotes(id);
    if (!notes) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    return NextResponse.json({ notes, defaults: await templateNotes(id) });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/** The template's default notes for this proposal; none when the template
 *  can't be loaded, so the presenter's own notes still show. */
async function templateNotes(proposalId: string): Promise<Record<string, string>> {
  try {
    const proposal = await getProposal(proposalId);
    if (!proposal) return {};
    const template = await loadTemplate(proposal.templateId);
    return defaultSpeakerNotes(template, proposal.context, proposal.lang);
  } catch (error) {
    console.warn(`Default speaker notes of proposal ${proposalId} failed:`, error);
    return {};
  }
}

/**
 * PATCH /api/proposals/[id]/notes — body `{ key, text }`. Sets one slide's
 * note; an empty `text` removes it.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    requireAuth(request);
    const body = (await request.json().catch(() => null)) as { key?: unknown; text?: unknown } | null;
    const key = body?.key;
    const text = body?.text;
    if (typeof key !== "string" || !key || key.length > MAX_KEY || typeof text !== "string") {
      return NextResponse.json({ error: "Body must be `{ key: string, text: string }`" }, { status: 400 });
    }
    if (text.length > MAX_NOTE) {
      return NextResponse.json({ error: `Notes are limited to ${MAX_NOTE} characters per slide` }, { status: 400 });
    }

    const found = await setSpeakerNote(id, key, text.trim() ? text : "");
    if (!found) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
