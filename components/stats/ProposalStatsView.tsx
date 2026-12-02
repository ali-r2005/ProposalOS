"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { http, toErrorMessage } from "@/lib/utils/http";
import { useLocale } from "@/components/LocaleProvider";
import type { ProposalStats } from "@/lib/proposal-stats";
import { formatDate, formatDuration, SlideTable, TotalsTiles } from "@/components/stats/StatsParts";

/** Reading statistics of one proposal's share links: totals, slide by slide, and each visit. */
export default function ProposalStatsView({
  proposalId,
  initialVersionId = "",
}: {
  proposalId: string;
  /** Version to show first ("" = all versions). */
  initialVersionId?: string;
}) {
  const { t } = useLocale();
  const [stats, setStats] = useState<ProposalStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** "" = all versions together. */
  const [versionId, setVersionId] = useState(initialVersionId);

  useEffect(() => {
    http
      .get<ProposalStats>(`/api/proposals/${proposalId}/views`, { params: versionId ? { version: versionId } : {} })
      .then(({ data }) => setStats(data))
      .catch((err) => setError(toErrorMessage(err, t("stats.loadFailed"))));
  }, [proposalId, versionId, t]);

  if (error) return <p className="text-red-400">{error}</p>;
  if (!stats) return <p className="text-[var(--app-muted)]">{t("stats.loading")}</p>;

  return (
    <div className="space-y-8">
      <header>
        <Link href="/stats" className="text-sm text-[var(--app-muted)] hover:text-[var(--app-text)]">
          {t("stats.back")}
        </Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-tight">{stats.proposal.title || t("stats.untitled")}</h1>
          <Link href={`/proposal/${proposalId}`} className="text-sm text-[var(--app-accent)]">
            {t("stats.openProposal")}
          </Link>
        </div>
        {stats.versions.length > 0 && (
          <div className="mt-4 flex items-center gap-2 text-sm">
            <label htmlFor="stats-version" className="text-[var(--app-muted)]">
              {t("stats.version.label")}
            </label>
            <select
              id="stats-version"
              value={versionId}
              onChange={(e) => setVersionId(e.target.value)}
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-1.5 text-sm"
            >
              <option value="">{t("stats.version.all", { count: stats.versions.length })}</option>
              {stats.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {t("stats.version.option", { number: v.number, visits: v.visits })}
                </option>
              ))}
            </select>
          </div>
        )}
        {stats.internalVisits > 0 && (
          <p className="mt-2 text-sm text-[var(--app-muted)]">
            {t("stats.internalNote", { count: stats.internalVisits })}
          </p>
        )}
      </header>

      {stats.totals.visits === 0 ? (
        <p className="text-[var(--app-muted)]">{t("stats.proposal.empty")}</p>
      ) : (
        <>
          <TotalsTiles totals={stats.totals} />

          <section>
            <h2 className="text-lg font-semibold">{t("stats.slides.title")}</h2>
            <p className="mb-3 mt-1 text-sm text-[var(--app-muted)]">{t("stats.slides.proposalHint")}</p>
            <SlideTable slides={stats.slides} />
          </section>

          <section>
            <h2 className="mb-3 text-lg font-semibold">{t("stats.visits.title")}</h2>
            <div className="overflow-x-auto rounded-xl border border-[var(--app-border)]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--app-panel)] text-xs uppercase tracking-wide text-[var(--app-muted)]">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t("stats.visits.when")}</th>
                    {stats.versions.length > 0 && (
                      <th className="px-4 py-2 font-medium">{t("stats.visits.version")}</th>
                    )}
                    <th className="px-4 py-2 font-medium">{t("stats.visits.device")}</th>
                    <th className="px-4 py-2 text-right font-medium">{t("stats.tile.reading")}</th>
                    <th className="px-4 py-2 text-right font-medium">{t("stats.visits.open")}</th>
                    <th className="px-4 py-2 text-right font-medium">{t("stats.visits.reached")}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.visits.map((visit) => (
                    <tr key={visit.id} className="border-t border-[var(--app-border)]">
                      <td className="whitespace-nowrap px-4 py-2">
                        {formatDate(visit.startedAt)}
                        {visit.returning && (
                          <span className="ml-2 text-xs text-[var(--app-muted)]">{t("stats.visits.returning")}</span>
                        )}
                      </td>
                      {stats.versions.length > 0 && (
                        <td className="px-4 py-2 text-[var(--app-muted)]">
                          {visit.version !== null ? `v${visit.version}` : "–"}
                        </td>
                      )}
                      <td className="px-4 py-2 text-[var(--app-muted)]">{visit.device ?? "–"}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatDuration(visit.activeMs)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-[var(--app-muted)]">
                        {formatDuration(visit.openMs)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {visit.reached} / {visit.slideCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
