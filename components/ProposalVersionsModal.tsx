"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { http, toErrorMessage } from "@/lib/utils/http";
import { useLocale } from "@/components/LocaleProvider";
import type { VersionSummary } from "@/lib/proposal-versions";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * The versions of a proposal (one per share): who sent each one and when,
 * what changed, how often the client opened it. Each can be viewed as sent,
 * or restored as the current draft.
 */
export default function ProposalVersionsModal({
  proposalId,
  onClose,
  onRestored,
}: {
  proposalId: string;
  onClose: () => void;
  /** The draft was replaced by a version: reload what shows it. */
  onRestored: () => void;
}) {
  const { t } = useLocale();
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    http
      .get<{ versions: VersionSummary[] }>(`/api/proposals/${proposalId}/versions`)
      .then(({ data }) => setVersions(data.versions))
      .catch((err) => setError(toErrorMessage(err, t("versions.loadFailed"))));
  }, [proposalId, t]);

  async function restore(version: VersionSummary) {
    if (!window.confirm(t("versions.restoreConfirm", { number: version.number }))) return;
    setRestoring(version.id);
    setError(null);
    setMessage(null);
    try {
      await http.post(`/api/proposals/${proposalId}/versions/${version.id}/restore`);
      setMessage(t("versions.restored", { number: version.number }));
      onRestored();
    } catch (err) {
      setError(toErrorMessage(err, t("versions.restoreFailed")));
    } finally {
      setRestoring(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-[var(--app-border)] bg-[var(--app-panel)] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {t("versions.title")}
            {versions && versions.length > 0 && <span className="ml-2 text-[var(--app-muted)]">({versions.length})</span>}
          </h2>
          <button type="button" onClick={onClose} className="text-xs text-[var(--app-muted)] hover:text-current">
            {t("versions.close")}
          </button>
        </div>
        <p className="mb-4 text-xs text-[var(--app-muted)]">{t("versions.hint")}</p>

        {message && <p className="mb-3 text-xs text-emerald-500">{message}</p>}
        {error && <p className="mb-3 text-xs text-red-400">{error}</p>}
        {!versions && !error && <p className="text-xs text-[var(--app-muted)]">{t("versions.loading")}</p>}
        {versions && versions.length === 0 && <p className="text-xs text-[var(--app-muted)]">{t("versions.empty")}</p>}

        {versions && versions.length > 0 && (
          <ol className="-mx-2 overflow-y-auto">
            {versions.map((version, index) => (
              <li
                key={version.id}
                className="flex items-start gap-3 rounded-lg px-2 py-3 hover:bg-[var(--app-bg)] [&+li]:border-t [&+li]:border-[var(--app-border)]"
              >
                <span
                  className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                    index === 0 ? "bg-[var(--app-accent)] text-white" : "border border-[var(--app-border)]"
                  }`}
                >
                  v{version.number}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs">
                    {formatDate(version.createdAt)}
                    {version.createdByName && (
                      <span className="text-[var(--app-muted)]"> · {t("versions.sentBy", { name: version.createdByName })}</span>
                    )}
                  </p>
                  {version.note && <p className="mt-1 text-sm">{version.note}</p>}
                  <p className="mt-1 text-xs text-[var(--app-muted)]">
                    {version.visits > 0
                      ? `${t("versions.visits", { count: version.visits })} · ${formatDate(version.lastViewedAt!)}`
                      : t("versions.noVisits")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <a
                    href={`/api/proposals/${proposalId}?v=${encodeURIComponent(version.id)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-[var(--app-border)] px-2.5 py-1 text-xs"
                  >
                    {t("versions.view")}
                  </a>
                  <Link
                    href={`/stats/${proposalId}?version=${encodeURIComponent(version.id)}`}
                    className="rounded-lg border border-[var(--app-border)] px-2.5 py-1 text-xs"
                  >
                    {t("versions.stats")}
                  </Link>
                  <button
                    type="button"
                    onClick={() => restore(version)}
                    disabled={restoring !== null}
                    className="rounded-lg border border-[var(--app-border)] px-2.5 py-1 text-xs disabled:opacity-40"
                  >
                    {restoring === version.id ? t("versions.restoring") : t("versions.restore")}
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
