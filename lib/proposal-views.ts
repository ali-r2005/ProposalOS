import { randomUUID } from "crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { proposalViews } from "@/lib/db/schema";
import { EngineError } from "@/lib/utils/error-handler";

/**
 * Reading statistics for public share links. The page sends cumulative totals
 * (never deltas), so a lost or out-of-order update is harmless: every stored
 * value only grows, and is capped by the time that really passed.
 */

const MAX_SLIDES = 300;
/** A visit stops being updated after this long (a tab left open for days). */
const MAX_SESSION_MS = 12 * 60 * 60 * 1000;
/** Clock slack between the browser's timer and the server's. */
const SLACK_MS = 60 * 1000;
const SLIDE_KEY = /^[\w.-]{1,100}#\d{1,4}$/;

export const startViewSchema = z.object({
  visitorId: z.string().max(64).optional(),
  slideCount: z.number().int().min(0).max(MAX_SLIDES),
  viewportWidth: z.number().int().min(0).max(20000).optional(),
});

export const viewProgressSchema = z.object({
  openMs: z.number().int().min(0),
  activeMs: z.number().int().min(0),
  maxSlide: z.number().int().min(-1).max(MAX_SLIDES),
  slides: z.record(z.string(), z.number().min(0)),
});

export type StartView = z.infer<typeof startViewSchema>;
export type ViewProgress = z.infer<typeof viewProgressSchema>;

function deviceFor(width: number | undefined): string | null {
  if (!width) return null;
  return width < 768 ? "mobile" : width < 1024 ? "tablet" : "desktop";
}

export async function startView(
  proposalId: string,
  input: StartView,
  meta: { internal: boolean; userAgent: string | null; versionId?: string | null }
): Promise<string> {
  const id = randomUUID();
  await getDb()
    .insert(proposalViews)
    .values({
      id,
      proposalId,
      versionId: meta.versionId ?? null,
      visitorId: input.visitorId ?? null,
      internal: meta.internal,
      slideCount: input.slideCount,
      viewportWidth: input.viewportWidth ?? null,
      device: deviceFor(input.viewportWidth),
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
    });
  return id;
}

export async function recordViewProgress(proposalId: string, viewId: string, input: ViewProgress): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(proposalViews)
    .where(and(eq(proposalViews.id, viewId), eq(proposalViews.proposalId, proposalId)))
    .limit(1);
  if (!row) throw new EngineError("View not found", 404);

  const elapsed = Date.now() - row.startedAt.getTime();
  if (elapsed > MAX_SESSION_MS) return;
  const limit = elapsed + SLACK_MS;

  const openMs = Math.min(Math.max(row.openMs, input.openMs), limit);
  const activeMs = Math.min(Math.max(row.activeMs, input.activeMs), openMs);
  const maxSlide = Math.max(row.maxSlide, Math.min(input.maxSlide, row.slideCount - 1));

  const slides: Record<string, number> = { ...row.slides };
  for (const [key, ms] of Object.entries(input.slides)) {
    if (!SLIDE_KEY.test(key)) continue;
    if (!(key in slides) && Object.keys(slides).length >= MAX_SLIDES) continue;
    slides[key] = Math.round(Math.min(Math.max(slides[key] ?? 0, ms), openMs));
  }

  await db
    .update(proposalViews)
    .set({ openMs, activeMs, maxSlide, slides, lastSeenAt: new Date() })
    .where(eq(proposalViews.id, viewId));
}
