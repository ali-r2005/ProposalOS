"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { http, toErrorMessage } from "@/lib/utils/http";
import { useLocale } from "@/components/LocaleProvider";
import type { TemplateSummary } from "@/lib/engine/types";
import type { OverviewStats } from "@/lib/proposal-stats";
import { formatDate, formatDuration, SlideTable, TotalsTiles } from "@/components/stats/StatsParts";

const PERIODS = [
  { days: 30, label: "stats.period.30" },
  { days: 90, label: "stats.period.90" },
  { days: 0, label: "stats.period.all" },
] as const;

const selectClass =
  "rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-1.5 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none";

/** Share-link reading statistics, across all templates or for one (with its slide-by-slide reading). */
export default function StatsOverview() {
  const { t } = useLocale();
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [days, setDays] = useState<number>(30);
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    http
      .get<TemplateSummary[]>("/api/templates")
      .then(({ data }) => setTemplates(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    http
      .get<OverviewStats>("/api/stats", { params: { ...(templateId ? { templateId } : {}), days } })
      .then(({ data }) => {
        setStats(data);
        setError(null);
      })
      .catch((err) => setError(toErrorMessage(err, t("stats.loadFailed"))))
      .finally(() => setLoading(false));
  }, [templateId, days, t]);

  const templateName = (id: string) => templates.find((tpl) => tpl.id === id)?.name ?? id;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label={t("stats.filter.template")}
          value={templateId}
          onChange={(e) => setTemplateId(e.target.value)}
          className={selectClass}
        >
          <option value="">{t("stats.filter.allTemplates")}</option>
          {templates.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.name}
            </option>
          ))}
        </select>
        <div className="flex gap-1 rounded-lg border border-[var(--app-border)] p-0.5" role="group">
          {PERIODS.map((period) => (
            <button
              key={period.days}
              type="button"
              aria-pressed={days === period.days}
              onClick={() => setDays(period.days)}
              className={`rounded-md px-3 py-1 text-sm transition ${
                days === period.days
                  ? "bg-[var(--app-accent)] text-white"
                  : "text-[var(--app-muted)] hover:text-[var(--app-text)]"
              }`}
            >
              {t(period.label)}
            </button>
          ))}
        </div>
        {loading && stats && <span className="text-sm text-[var(--app-muted)]">{t("stats.loading")}</span>}
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {!stats && loading && <p className="text-[var(--app-muted)]">{t("stats.loading")}</p>}

      {stats && (
        <>
          <TotalsTiles totals={stats.totals} />

          {stats.slides && (
            <section>
              <h2 className="text-lg font-semibold">{t("stats.slides.title")}</h2>
              <p className="mb-3 mt-1 text-sm text-[var(--app-muted)]">{t("stats.slides.templateHint")}</p>
              <SlideTable slides={stats.slides} />
            </section>
          )}

          <section>
            <h2 className="mb-3 text-lg font-semibold">{t("stats.proposals.title")}</h2>
            {stats.proposals.length === 0 ? (
              <p className="text-sm text-[var(--app-muted)]">{t("stats.empty")}</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--app-border)]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[var(--app-panel)] text-xs uppercase tracking-wide text-[var(--app-muted)]">
                    <tr>
                      <th className="px-4 py-2 font-medium">{t("history.column.name")}</th>
                      {!templateId && <th className="px-4 py-2 font-medium">{t("history.column.template")}</th>}
                      <th className="px-4 py-2 text-right font-medium">{t("stats.tile.visits")}</th>
                      <th className="px-4 py-2 text-right font-medium">{t("stats.tile.reading")}</th>
                      <th className="px-4 py-2 text-right font-medium">{t("stats.tile.reach")}</th>
                      <th className="px-4 py-2 font-medium">{t("stats.proposals.last")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.proposals.map((row) => (
                      <tr key={row.id} className="border-t border-[var(--app-border)] hover:bg-[var(--app-panel)]">
                        <td className="px-4 py-2">
                          <Link href={`/stats/${row.id}`} className="text-[var(--app-accent)]">
                            {row.title || t("stats.untitled")}
                          </Link>
                        </td>
                        {!templateId && (
                          <td className="px-4 py-2 text-[var(--app-muted)]">{templateName(row.templateId)}</td>
                        )}
                        <td className="px-4 py-2 text-right tabular-nums">
                          {row.visits}
                          {row.visitors !== row.visits && (
                            <span className="text-[var(--app-muted)]"> · {t("stats.proposals.people", { count: row.visitors })}</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatDuration(row.avgActiveMs)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{row.avgReachPct} %</td>
                        <td className="whitespace-nowrap px-4 py-2 text-[var(--app-muted)]">{formatDate(row.lastViewedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
