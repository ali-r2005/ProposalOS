"use client";

import { useEffect, useState } from "react";
import { http, toErrorMessage } from "@/lib/utils/http";
import { useLocale } from "@/components/LocaleProvider";

interface SwitchState {
  key: string;
  label: string;
  options: Array<{ label: string; value: string }>;
  value: string;
}

/**
 * The template's switch (manifest `switch`), shown on the proposal page as one
 * button per option of that select field. Choosing one saves the value and
 * rebuilds the slides; `onSwitched` reloads the preview. Renders nothing for
 * templates without a switch.
 */
export default function ProposalSwitch({ proposalId, onSwitched }: { proposalId: string; onSwitched: () => void }) {
  const { t } = useLocale();
  const [state, setState] = useState<SwitchState | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    http
      .get<{ switch: SwitchState | null }>(`/api/proposals/${encodeURIComponent(proposalId)}/switch`)
      .then(({ data }) => setState(data.switch))
      .catch(() => setState(null));
  }, [proposalId]);

  if (!state) return null;

  async function choose(value: string) {
    if (!state || saving || value === state.value) return;
    setSaving(value);
    setError(null);
    try {
      await http.put(`/api/proposals/${encodeURIComponent(proposalId)}/switch`, { value }, { timeout: 90_000 });
      setState({ ...state, value });
      onSwitched();
    } catch (err) {
      setError(toErrorMessage(err, t("switch.error")));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <div
        role="radiogroup"
        aria-label={state.label}
        title={t("switch.hint")}
        className="flex rounded-full border border-[var(--app-border)] p-0.5"
      >
        {state.options.map((option) => {
          const active = option.value === state.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={saving !== null}
              onClick={() => void choose(option.value)}
              className={`rounded-full px-3 py-1 text-xs disabled:opacity-60 ${
                active ? "bg-[var(--app-accent)] font-semibold text-white" : "text-[var(--app-muted)]"
              }`}
            >
              {saving === option.value ? t("switch.saving") : option.label}
            </button>
          );
        })}
      </div>
      {error && <span className="text-xs text-red-400">{error}</span>}
    </div>
  );
}
