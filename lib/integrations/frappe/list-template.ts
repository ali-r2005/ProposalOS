import { http, toErrorMessage } from "@/lib/utils/http";
import type { TemplateSavedEvent } from "../types";
import { frappeAuthHeaders, frappeBaseUrl, isFrappeConfigured } from "./client";

const DOCTYPE_PATH = "/api/resource/Template";
const TIMEOUT_MS = 10_000;

/**
 * Adds a template to the CRM's Template list, so it can be chosen in a deal's
 * template field. The record's name is the template id, which the deal's
 * "Créer reco" button puts in the link it opens. An entry that is already
 * there is left as it is: its label may have been changed in the CRM.
 */
export async function listTemplateInCrm({ templateId, name }: TemplateSavedEvent): Promise<void> {
  if (!isFrappeConfigured()) return;
  const url = `${frappeBaseUrl()}${DOCTYPE_PATH}`;
  const options = { headers: frappeAuthHeaders(), timeout: TIMEOUT_MS, validateStatus: () => true };
  try {
    const existing = await http.get(`${url}/${encodeURIComponent(templateId)}`, options);
    if (existing.status === 200) return;
    if (existing.status !== 404) throw new Error(`the CRM answered HTTP ${existing.status}`);

    const created = await http.post(url, { name: templateId, template_name: name }, options);
    // 409: somebody added it in between.
    if (created.status !== 200 && created.status !== 409) throw new Error(`the CRM answered HTTP ${created.status}`);
  } catch (error) {
    const message = toErrorMessage(error, "unknown error");
    console.error(`Template ${templateId} was not added to the CRM:`, message);
    throw new Error(message);
  }
}
