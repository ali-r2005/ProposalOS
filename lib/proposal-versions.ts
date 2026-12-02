import { randomUUID } from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { proposals, proposalVersions, proposalViews, users } from "@/lib/db/schema";
import type { BusinessContext } from "@/lib/engine/types";

/**
 * Versions of a proposal: a frozen copy saved each time it is shared. The
 * proposal row stays the editable draft; a share link points to one version.
 */

export const MAX_VERSION_NOTE = 500;

export interface VersionAuthor {
  id: string | null;
  name: string | null;
}

export interface VersionSummary {
  id: string;
  number: number;
  title: string | null;
  lang: string | null;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
  /** Client visits of links to this version (team visits left out). */
  visits: number;
  lastViewedAt: string | null;
}

export interface StoredVersion {
  id: string;
  proposalId: string;
  number: number;
  title: string | null;
  lang: string | null;
  html: string;
  context: BusinessContext;
}

/** The signed-in user who shares, as stored on the version. */
export async function versionAuthor(userId: string): Promise<VersionAuthor> {
  const [user] = await getDb()
    .select({ id: users.id, name: users.displayName })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user ?? { id: null, name: null };
}

/**
 * Saves the proposal as it is now as its next version, and returns it. When
 * nothing changed since the last version, that version is returned instead
 * (`created: false`), so sending the same proposal twice doesn't count twice.
 * Returns undefined when the proposal doesn't exist.
 */
export async function createVersion(
  proposalId: string,
  author: VersionAuthor,
  note?: string | null
): Promise<{ id: string; number: number; created: boolean } | undefined> {
  const db = getDb();
  const [proposal] = await db
    .select({ title: proposals.title, lang: proposals.lang, html: proposals.html, context: proposals.context })
    .from(proposals)
    .where(eq(proposals.id, proposalId))
    .limit(1);
  if (!proposal) return undefined;

  const [latest] = await db
    .select({
      id: proposalVersions.id,
      number: proposalVersions.number,
      title: proposalVersions.title,
      lang: proposalVersions.lang,
      html: proposalVersions.html,
      note: proposalVersions.note,
    })
    .from(proposalVersions)
    .where(eq(proposalVersions.proposalId, proposalId))
    .orderBy(desc(proposalVersions.number))
    .limit(1);

  const cleanNote = note?.trim().slice(0, MAX_VERSION_NOTE) || null;
  if (latest && latest.html === proposal.html && latest.title === proposal.title && latest.lang === proposal.lang) {
    if (cleanNote && !latest.note) {
      await db.update(proposalVersions).set({ note: cleanNote }).where(eq(proposalVersions.id, latest.id));
    }
    return { id: latest.id, number: latest.number, created: false };
  }

  // Two shares at the same moment would pick the same number: the unique
  // index rejects the second one, which then takes the next number.
  for (let attempt = 0; attempt < 3; attempt++) {
    const [{ next }] = await db
      .select({ next: sql<number>`coalesce(max(${proposalVersions.number}), 0) + 1` })
      .from(proposalVersions)
      .where(eq(proposalVersions.proposalId, proposalId));
    const id = randomUUID();
    try {
      await db.insert(proposalVersions).values({
        id,
        proposalId,
        number: Number(next),
        title: proposal.title,
        lang: proposal.lang,
        html: proposal.html,
        context: proposal.context,
        note: cleanNote,
        createdBy: author.id,
        createdByName: author.name,
      });
      return { id, number: Number(next), created: true };
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
  return undefined;
}

/** Every version of a proposal, newest first, with its client visits. */
export async function listVersions(proposalId: string): Promise<VersionSummary[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: proposalVersions.id,
      number: proposalVersions.number,
      title: proposalVersions.title,
      lang: proposalVersions.lang,
      note: proposalVersions.note,
      createdByName: proposalVersions.createdByName,
      createdAt: proposalVersions.createdAt,
      visits: sql<number>`count(${proposalViews.id}) filter (where ${proposalViews.internal} = false)`,
      lastViewedAt: sql<string | null>`max(${proposalViews.startedAt}) filter (where ${proposalViews.internal} = false)`,
    })
    .from(proposalVersions)
    .leftJoin(proposalViews, eq(proposalViews.versionId, proposalVersions.id))
    .where(eq(proposalVersions.proposalId, proposalId))
    .groupBy(proposalVersions.id)
    .orderBy(desc(proposalVersions.number));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    visits: Number(row.visits),
    lastViewedAt: row.lastViewedAt ? new Date(row.lastViewedAt).toISOString() : null,
  }));
}

/** One version of a proposal (undefined when it isn't one of this proposal's). */
export async function getVersion(proposalId: string, versionId: string): Promise<StoredVersion | undefined> {
  const [row] = await getDb()
    .select()
    .from(proposalVersions)
    .where(and(eq(proposalVersions.id, versionId), eq(proposalVersions.proposalId, proposalId)))
    .limit(1);
  if (!row) return undefined;
  return {
    id: row.id,
    proposalId: row.proposalId,
    number: row.number,
    title: row.title,
    lang: row.lang,
    html: row.html,
    context: row.context as BusinessContext,
  };
}

/**
 * Copies a version back into the proposal's draft (slides, values, name and
 * language). Versions themselves never change, so restoring loses nothing
 * that was sent; the next share saves the restored draft as a new version.
 */
export async function restoreVersion(proposalId: string, versionId: string): Promise<StoredVersion | undefined> {
  const version = await getVersion(proposalId, versionId);
  if (!version) return undefined;
  await getDb()
    .update(proposals)
    .set({
      html: version.html,
      context: version.context,
      title: version.title,
      lang: version.lang,
      updatedAt: new Date(),
    })
    .where(eq(proposals.id, proposalId));
  return version;
}
