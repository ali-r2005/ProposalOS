import { NextResponse } from "next/server";
import { loadTemplate } from "@/lib/engine/core/template-loader";
import { renderFromContext } from "@/lib/engine/core/pipeline";
import { requireAuth } from "@/lib/auth/context";
import { EngineError, toErrorResponse } from "@/lib/utils/error-handler";

/**
 * POST /api/templates/[id]/preview — body `{ values, lang? }`
 *
 * Render a single-file template with these values and return `{ html, slides }`.
 * Nothing is saved, and missing values are allowed. Folder templates are
 * refused: they need their providers and AI prompts to run first.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireAuth(request);
    const { id } = await params;
    const { values, lang } = (await request.json()) as { values?: unknown; lang?: unknown };
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      throw new EngineError("`values` must be an object", 400);
    }
    const template = await loadTemplate(id);
    if (!template.inline) throw new EngineError("Only single-file templates can be previewed without saving", 400);
    const result = await renderFromContext(template, values as Record<string, unknown>, typeof lang === "string" ? lang : null);
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
