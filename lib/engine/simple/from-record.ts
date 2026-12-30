import { callAiForJson } from "@/lib/engine/ai/ai";
import { generatePresentation, type GenerateResult } from "@/lib/engine/core/pipeline";
import { resolveLanguage } from "@/lib/engine/i18n/language";
import type { LoadedTemplate } from "@/lib/engine/types";
import { missingFields, readClaudeAnswer, writingRequest, type FormValues } from "@/lib/forms/claude-request";
import { runPlugins } from "@/lib/plugins/plugin-loader";
import type { ProviderRecords } from "@/lib/providers/provider-interface";
import { loadProvider } from "@/lib/providers/provider-loader";
import { EngineError } from "@/lib/utils/error-handler";

/** A slow AI must not hold the proposal back: past this, it is made without. */
const WRITING_LIMIT_MS = 40_000;

/** The records a single-file template can be filled from, by its shared source. */
export async function templateRecords(template: LoadedTemplate): Promise<ProviderRecords | undefined> {
  const source = template.inline?.prefill?.source;
  return source ? (await loadProvider(template, source)).records : undefined;
}

/** The texts the template asks an AI to write and the record doesn't have. */
async function writeTexts(template: LoadedTemplate, values: FormValues, language: string): Promise<FormValues> {
  const groups = template.inline?.forms ?? [];
  const { write } = missingFields(groups, values);
  if (!write.length) return {};
  const prompt = writingRequest({
    templateName: template.manifest.name,
    guide: template.inline?.guide,
    language,
    groups,
    values,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), WRITING_LIMIT_MS);
  });
  const answer = await Promise.race([callAiForJson(prompt), tooLate]);
  clearTimeout(timer);
  if (!answer) {
    console.error(`Template "${template.id}": the AI wrote nothing, the proposal is made without its texts`);
    return {};
  }
  const asked = new Set(write.map((field) => field.key));
  const texts = readClaudeAnswer(JSON.stringify(answer), groups) ?? {};
  return Object.fromEntries(Object.entries(texts).filter(([key]) => asked.has(key)));
}

/**
 * Make a proposal from one record, with nobody filling a form: the values come
 * from the record, the missing texts from the AI. A value nobody has stays
 * empty on the slides and can be added afterwards.
 */
export async function presentationFromRecord(
  template: LoadedTemplate,
  records: ProviderRecords,
  id: string,
  lang?: string
): Promise<GenerateResult & { title: string }> {
  const record = await records.get(id);
  if (!record) throw new EngineError(`${records.label} "${id}" was not found`, 404);
  const language = resolveLanguage(template.manifest, lang ?? record.lang);
  const values = await runPlugins(template, "onMount", { [records.param]: id, lang: language });
  const texts = await writeTexts(template, values, language);
  const result = await generatePresentation(template.id, { ...values, ...texts }, language);
  return { ...result, title: record.label };
}
