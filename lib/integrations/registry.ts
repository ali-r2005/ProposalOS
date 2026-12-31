import type { Integration, IntegrationStatus, PictureFile, ProposalViewEvent, TemplateSavedEvent } from "./types";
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

/** Keeps a picture in the first connected app that can, and returns its address. */
export async function storePicture(file: PictureFile): Promise<string> {
  for (const { env, storePicture: store } of integrations) {
    if (store && env.every((name) => name.endsWith("_URL") || process.env[name])) return store(file);
  }
  throw new EngineError("No connected app can keep pictures", 503);
}
