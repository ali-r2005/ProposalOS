import { and, desc, eq, gte, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { proposals, proposalVersions, proposalViews } from "@/lib/db/schema";

/**
 * Reading statistics built from `proposal_views`, for the stats pages.
 * Template-agnostic: slides are only known by their `<sectionId>#<n>` keys and
 * their order in a proposal's HTML. Team views (`internal`) are left out.
 */

/** A visit with less active reading than this counts as a bounce. */
export const BOUNCE_MS = 10_000;
/** Most visits read for one overview (newest first). */
const MAX_VIEWS = 5000;

export interface StatsTotals {
  visits: number;
  visitors: number;
  avgActiveMs: number;
  medianActiveMs: number;
  /** Average share of the slides reached, 0–100. */
  avgReachPct: number;
  /** Share of visits under BOUNCE_MS of reading, 0–100. */
  bouncePct: number;
  devices: Record<string, number>;
}

export interface SlideStat {
  key: string;
  /** 1-based position in the proposal, null when the slide is no longer in it. */
  position: number | null;
  /** Share of visits that spent reading time on this slide, 0–100. */
  seenPct: number;
  /** Average reading time among the visits that saw it. */
  avgMs: number;
}

export interface ProposalStatsRow {
  id: string;
  title: string | null;
  templateId: string;
  visits: number;
  visitors: number;
  lastViewedAt: string;
  avgActiveMs: number;
  avgReachPct: number;
}

export interface VisitRow {
  id: string;
  startedAt: string;
  device: string | null;
  openMs: number;
  activeMs: number;
  reached: number;
  slideCount: number;
  returning: boolean;
  /** Version number the link opened (null for links made before versions). */
  version: number | null;
}

interface ViewLike {
  visitorId: string | null;
  activeMs: number;
  maxSlide: number;
  slideCount: number;
  slides: Record<string, number>;
  device: string | null;
}

/** Slide keys in page order, read from a proposal's stored HTML (server-side twin of lib/present/slides.ts). */
export function slideOrder(html: string): string[] {
  const seen = new Map<string, number>();
  const keys: string[] = [];
  const tag = /<[a-z][\w-]*\b[^>]*\bclass\s*=\s*["'][^"']*\bslide-wrapper\b[^"']*["'][^>]*>/gi;
  for (const match of html.matchAll(tag)) {
    const section = /\bdata-section\s*=\s*["']([^"']*)["']/i.exec(match[0])?.[1];
    const sectionId = section || `slide-${keys.length + 1}`;
    const occurrence = (seen.get(sectionId) ?? 0) + 1;
    seen.set(sectionId, occurrence);
    keys.push(`${sectionId}#${occurrence}`);
  }
  return keys;
}

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const reachPct = (v: ViewLike) => (v.slideCount > 0 ? (100 * (v.maxSlide + 1)) / v.slideCount : 0);

function totalsOf(views: ViewLike[]): StatsTotals {
  const devices: Record<string, number> = {};
  for (const v of views) {
    const device = v.device ?? "unknown";
    devices[device] = (devices[device] ?? 0) + 1;
  }
  const active = views.map((v) => v.activeMs);
  return {
    visits: views.length,
    visitors: new Set(views.map((v, i) => v.visitorId ?? `anonymous-${i}`)).size,
    avgActiveMs: Math.round(average(active)),
    medianActiveMs: Math.round(median(active)),
    avgReachPct: Math.round(average(views.map(reachPct))),
    bouncePct: views.length ? Math.round((100 * active.filter((ms) => ms < BOUNCE_MS).length) / views.length) : 0,
    devices,
  };
}

/** Per-slide reading, in `order`; slides seen but missing from `order` come last. */
function slideStats(views: ViewLike[], order: string[]): SlideStat[] {
  const time = new Map<string, number[]>();
  for (const v of views) {
    for (const [key, ms] of Object.entries(v.slides)) {
      if (ms <= 0) continue;
      const list = time.get(key) ?? [];
      list.push(ms);
      time.set(key, list);
    }
  }
  const extra = [...time.keys()].filter((key) => !order.includes(key)).sort();
  return [...order, ...extra].map((key) => {
    const list = time.get(key) ?? [];
    const index = order.indexOf(key);
    return {
      key,
      position: index >= 0 ? index + 1 : null,
      seenPct: views.length ? Math.round((100 * list.length) / views.length) : 0,
      avgMs: Math.round(average(list)),
    };
  });
}

export interface OverviewStats {
  totals: StatsTotals;
  proposals: ProposalStatsRow[];
  /** Only for a single template: slide reading in the order of its most-read proposal. */
  slides: SlideStat[] | null;
}

/** Overview of client visits, optionally for one template and since a date. */
export async function overviewStats(filter: { templateId?: string; since?: Date }): Promise<OverviewStats> {
  const db = getDb();
  const where: SQL[] = [eq(proposalViews.internal, false)];
  if (filter.templateId) where.push(eq(proposals.templateId, filter.templateId));
  if (filter.since) where.push(gte(proposalViews.startedAt, filter.since));

  const rows = await db
    .select({
      proposalId: proposalViews.proposalId,
      title: proposals.title,
      templateId: proposals.templateId,
      visitorId: proposalViews.visitorId,
      startedAt: proposalViews.startedAt,
      activeMs: proposalViews.activeMs,
      maxSlide: proposalViews.maxSlide,
      slideCount: proposalViews.slideCount,
      slides: proposalViews.slides,
      device: proposalViews.device,
    })
    .from(proposalViews)
    .innerJoin(proposals, eq(proposals.id, proposalViews.proposalId))
    .where(and(...where))
    .orderBy(desc(proposalViews.startedAt))
    .limit(MAX_VIEWS);

  const byProposal = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byProposal.get(row.proposalId) ?? [];
    list.push(row);
    byProposal.set(row.proposalId, list);
  }

  const proposalRows: ProposalStatsRow[] = [...byProposal.values()].map((views) => {
    const totals = totalsOf(views);
    return {
      id: views[0].proposalId,
      title: views[0].title,
      templateId: views[0].templateId,
      visits: totals.visits,
      visitors: totals.visitors,
      lastViewedAt: views[0].startedAt.toISOString(), // rows are newest first
      avgActiveMs: totals.avgActiveMs,
      avgReachPct: totals.avgReachPct,
    };
  });

  let slides: SlideStat[] | null = null;
  if (filter.templateId) {
    const mostRead = [...proposalRows].sort((a, b) => b.visits - a.visits)[0];
    let order: string[] = [];
    if (mostRead) {
      const [proposal] = await db
        .select({ html: proposals.html })
        .from(proposals)
        .where(eq(proposals.id, mostRead.id))
        .limit(1);
      order = proposal ? slideOrder(proposal.html) : [];
    }
    slides = slideStats(rows, order);
  }

  return { totals: totalsOf(rows), proposals: proposalRows, slides };
}

export interface VersionStat {
  id: string;
  number: number;
  /** Client visits of links to this version. */
  visits: number;
}

export interface ProposalStats {
  proposal: { id: string; title: string | null; templateId: string };
  /** Every shared version, newest first, to filter by. */
  versions: VersionStat[];
  /** The version the figures are for; null = all versions together. */
  versionId: string | null;
  totals: StatsTotals;
  slides: SlideStat[];
  visits: VisitRow[];
  /** Visits by the team (signed in), not counted above. */
  internalVisits: number;
}

/**
 * Every client visit of one proposal, with per-slide reading in page order.
 * With `versionId`, only the visits of links to that version, and its slides.
 * Returns null when the proposal (or that version of it) doesn't exist.
 */
export async function proposalStats(proposalId: string, versionId?: string | null): Promise<ProposalStats | null> {
  const db = getDb();
  const [proposal] = await db
    .select({ id: proposals.id, title: proposals.title, templateId: proposals.templateId, html: proposals.html })
    .from(proposals)
    .where(eq(proposals.id, proposalId))
    .limit(1);
  if (!proposal) return null;

  const versions = await db
    .select({ id: proposalVersions.id, number: proposalVersions.number, html: proposalVersions.html })
    .from(proposalVersions)
    .where(eq(proposalVersions.proposalId, proposalId))
    .orderBy(desc(proposalVersions.number));
  const selected = versionId ? versions.find((v) => v.id === versionId) : undefined;
  if (versionId && !selected) return null;
  const numberOf = new Map(versions.map((v) => [v.id, v.number]));

  const all = await db
    .select()
    .from(proposalViews)
    .where(eq(proposalViews.proposalId, proposalId))
    .orderBy(desc(proposalViews.startedAt))
    .limit(MAX_VIEWS);
  const clientViews = all.filter((v) => !v.internal);
  const views = selected ? clientViews.filter((v) => v.versionId === selected.id) : clientViews;
  const internalVisits = all.filter((v) => v.internal && (!selected || v.versionId === selected.id)).length;

  const visitsPerVersion = new Map<string, number>();
  for (const v of clientViews) {
    if (v.versionId) visitsPerVersion.set(v.versionId, (visitsPerVersion.get(v.versionId) ?? 0) + 1);
  }

  // A visitor is "returning" on every visit except their first one.
  const firstVisit = new Map<string, string>();
  for (const v of [...views].reverse()) {
    if (v.visitorId && !firstVisit.has(v.visitorId)) firstVisit.set(v.visitorId, v.id);
  }

  return {
    proposal: { id: proposal.id, title: proposal.title, templateId: proposal.templateId },
    versions: versions.map((v) => ({ id: v.id, number: v.number, visits: visitsPerVersion.get(v.id) ?? 0 })),
    versionId: selected?.id ?? null,
    totals: totalsOf(views),
    slides: slideStats(views, slideOrder(selected ? selected.html : proposal.html)),
    visits: views.slice(0, 100).map((v) => ({
      id: v.id,
      startedAt: v.startedAt.toISOString(),
      device: v.device,
      openMs: v.openMs,
      activeMs: v.activeMs,
      reached: v.maxSlide + 1,
      slideCount: v.slideCount,
      returning: Boolean(v.visitorId && firstVisit.get(v.visitorId) !== v.id),
      version: v.versionId ? numberOf.get(v.versionId) ?? null : null,
    })),
    internalVisits,
  };
}
