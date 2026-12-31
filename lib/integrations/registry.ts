import type { Integration, IntegrationStatus, PictureFile, PictureHooks, PicturePage, PictureQuery, ProposalViewEvent, TemplateSavedEvent } from "./types";
import { EngineError } from "@/lib/utils/error-handler";
import { frappeIntegration } from "./frappe";

/** Every integration the app knows. Add a new one here. */
export const integrations: Integration[] = [frappeIntegration];

/** Checks all integrations in parallel. */
export function checkIntegrations(): Promise<IntegrationStatus[]> {
  return Promise.all(integrations.map((integration) => integration.check()));
}

/** Tells every integration that a share link was viewed. Never throws. */
export async function notifyProposalView(event: ProposalViewEvent): Promise<void> {
  await Promise.allSettled(integrations.map((integration) => integration.onProposalView?.(event)));
}

/** Tells every integration that a template was saved. Never throws: returns
 *  the names of the integrations that could not be told. */
export async function notifyTemplateSaved(event: TemplateSavedEvent): Promise<string[]> {
  const results = await Promise.allSettled(integrations.map((integration) => integration.onTemplateSaved?.(event)));
  return integrations.filter((_, i) => results[i].status === "rejected").map((integration) => integration.name);
}

/** The first connected app that can do this with pictures. */
function forPictures<K extends keyof PictureHooks>(what: K): NonNullable<PictureHooks[K]> {
  for (const integration of integrations) {
    const hook = integration[what];
    if (hook && integration.env.every((name) => name.endsWith("_URL") || process.env[name])) return hook;
  }
  throw new EngineError("No connected app can keep pictures", 503);
}

/** Keeps a picture and returns its public address. */
export const storePicture = async (file: PictureFile): Promise<string> => forPictures("storePicture")(file);

/** The pictures kept so far, a page at a time. */
export const listPictures = async (query: PictureQuery): Promise<PicturePage> => forPictures("listPictures")(query);
