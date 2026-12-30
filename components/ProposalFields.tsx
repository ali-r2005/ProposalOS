"use client";

import { FormFieldInput } from "@/components/ProposalForm";
import { useLocale } from "@/components/LocaleProvider";
import type { FormGroup } from "@/lib/engine/types";
import type { FormValues } from "@/lib/forms/claude-request";
import { valueOrigin, type ValueOrigin } from "@/lib/forms/value-origin";

const BADGE: Record<ValueOrigin, string> = {
  source: "bg-green-500/10 text-green-600",
  ai: "bg-[var(--app-accent)] text-white",
  person: "border border-[var(--app-border)] text-[var(--app-muted)]",
  nobody: "bg-amber-500/10 text-amber-600",
};

/** A proposal's values by the form's own names and steps, empty ones included,
 *  each with where it comes from. */
export default function ProposalFields({
  groups,
  values,
  fromSource,
  onChange,
}: {
  groups: FormGroup[];
  values: FormValues;
  fromSource: FormValues | null;
  onChange: (key: string, value: unknown) => void;
}) {
  const { t } = useLocale();
  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <section key={group.id}>
          <h2 className="mb-3 text-base font-semibold">{group.title}</h2>
          <div className="space-y-5">
            {group.fields.map((field) => {
              const origin = valueOrigin(field, values, fromSource);
              return (
                <div key={field.key} data-context-key={field.key} className="rounded-lg transition-shadow">
                  <div className="mb-1 flex items-start justify-between gap-3">
                    <span className="text-sm font-medium">{field.label}</span>
                    {origin && (
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[origin]}`}>
                        {t(`edit.from.${origin}`)}
                      </span>
                    )}
                  </div>
                  <FormFieldInput field={field} value={values[field.key]} onChange={(value) => onChange(field.key, value)} />
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
