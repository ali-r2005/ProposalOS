"use client";

import { useState } from "react";
import { toErrorMessage } from "@/lib/utils/http";
import { useLocale } from "@/components/LocaleProvider";
import type { EditableProposalName } from "@/components/useProposalName";

/**
 * A proposal's name in a page header, renamed in place: click the name (or
 * the pencil), type, then Enter or click away to save; Esc cancels.
 */
export default function ProposalNameField({ proposal, className = "" }: { proposal: EditableProposalName; className?: string }) {
  const { t } = useLocale();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function commit() {
    if (draft === null) return;
    const next = draft.trim();
    if (next === (proposal.title ?? "")) {
      setDraft(null);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await proposal.rename(next);
      setDraft(null);
    } catch (err) {
      setError(toErrorMessage(err, t("proposal.renameFailed")));
    } finally {
      setSaving(false);
    }
  }

  if (draft !== null) {
    return (
      <div className={className}>
        <input
          autoFocus
          value={draft}
          maxLength={200}
          disabled={saving}
          placeholder={t("proposal.renamePlaceholder")}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void commit();
            } else if (e.key === "Escape") {
              setDraft(null);
              setError(null);
            }
          }}
          className="w-80 max-w-full rounded border border-[var(--app-accent)] bg-[var(--app-bg)] px-2 py-0.5 text-xs outline-none disabled:opacity-60"
        />
        {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
      </div>
    );
  }

  return (
    <div className={className}>
      <button
        type="button"
        disabled={!proposal.loaded}
        onClick={() => setDraft(proposal.title ?? "")}
        title={t("proposal.rename")}
        className="group flex max-w-full items-center gap-1.5 rounded text-left text-xs text-[var(--app-muted)] hover:text-[var(--app-text)] disabled:cursor-default"
      >
        <span className="truncate">{proposal.name}</span>
        {proposal.loaded && (
          <span aria-hidden className="opacity-0 transition-opacity group-hover:opacity-100">✎</span>
        )}
        <span className="sr-only">{t("proposal.rename")}</span>
      </button>
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
