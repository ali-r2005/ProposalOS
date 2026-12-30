import { randomUUID } from "crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { templateVersions } from "@/lib/db/schema";

/** Templates saved in the database: one row per save, the highest number is live. */

export interface SavedDefinition {
  number: number;
  definition: string;
  createdByName: string | null;
  createdAt: Date;
}

const columns = {
  number: templateVersions.number,
  definition: templateVersions.definition,
  createdByName: templateVersions.createdByName,
  createdAt: templateVersions.createdAt,
};

/** The version in use, or an older one by its number. */
export async function latestDefinition(templateId: string, number?: number): Promise<SavedDefinition | undefined> {
  const [row] = await getDb()
    .select(columns)
    .from(templateVersions)
    .where(and(eq(templateVersions.templateId, templateId), number === undefined ? undefined : eq(templateVersions.number, number)))
    .orderBy(desc(templateVersions.number))
    .limit(1);
  return row;
}

/** The version in use of every saved template. */
export async function latestDefinitions(): Promise<Array<{ templateId: string; definition: string }>> {
  return getDb()
    .selectDistinctOn([templateVersions.templateId], { templateId: templateVersions.templateId, definition: templateVersions.definition })
    .from(templateVersions)
    .orderBy(templateVersions.templateId, desc(templateVersions.number));
}

/** Save version `number`. False when somebody else saved that number first. */
export async function insertDefinition(
  templateId: string,
  number: number,
  definition: string,
  author: { id: string; name: string }
): Promise<boolean> {
  const rows = await getDb()
    .insert(templateVersions)
    .values({ id: randomUUID(), templateId, number, definition, createdBy: author.id, createdByName: author.name })
    .onConflictDoNothing({ target: [templateVersions.templateId, templateVersions.number] })
    .returning({ id: templateVersions.id });
  return rows.length === 1;
}
