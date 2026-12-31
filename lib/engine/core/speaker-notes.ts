import type { BlueprintSection, BusinessContext, LoadedTemplate } from "@/lib/engine/types";
import { expand } from "@/lib/engine/expansion";
import { renderText, withoutBold } from "@/lib/engine/renderer/handlebars-engine";
import { resolveLanguage, withLanguage } from "@/lib/engine/i18n/language";
import { devWarn } from "@/lib/utils/error-handler";

/** The section's note text for `lang`: the text itself, that language's text,
 *  or the template default language's text. */
function noteSource(section: BlueprintSection, lang: string, defaultLang: string): string {
  const note = section.speakerNote;
  if (!note) return "";
  if (typeof note === "string") return note;
  return note[lang] ?? note[defaultLang] ?? "";
}

/**
 * The template's default presenter notes for a proposal, keyed like the
 * presenter view's slides (`<sectionId>#<occurrence>`, see lib/present/slides.ts).
 * Each section's `speakerNote` is rendered with the data of each of its
 * slides, the same expansion the slides use. Worked out on demand from the
 * stored context, never written into the proposal's HTML, so it stays private.
 */
export function defaultSpeakerNotes(
  template: LoadedTemplate,
  context: BusinessContext,
  lang: string | null | undefined
): Record<string, string> {
  const resolved = resolveLanguage(template.manifest, lang);
  const localized = withLanguage(template, context, resolved);
  const notes: Record<string, string> = {};
  for (const section of template.blueprint.sections) {
    const source = noteSource(section, resolved, template.manifest.lang);
    if (!source) continue;
    try {
      expand(section, localized).forEach((data, index) => {
        const spoken = renderText(source, data).trim();
        // Bold words of a slide text are just words in the notes.
        const text = template.inline ? withoutBold(spoken) : spoken;
        if (text) notes[`${section.id}#${index + 1}`] = text;
      });
    } catch (error) {
      // One broken note shouldn't hide the others.
      devWarn(`Skipping speaker note of section "${section.id}": ${(error as Error).message}`);
    }
  }
  return notes;
}
