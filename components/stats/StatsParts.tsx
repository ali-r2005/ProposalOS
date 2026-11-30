"use client";

import { useLocale } from "@/components/LocaleProvider";
import type { SlideStat, StatsTotals } from "@/lib/proposal-stats";

/** A slide is flagged when few visits read it, or readers barely stopped on it. */
const LOW_SEEN_PCT = 50;
const LOW_AVG_MS = 3000;

/** 75000 → "1 min 15 s"; 8000 → "8 s". */
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** "activity-detail#2" → "activity-detail (2)"; the first occurrence has no number. */
export function slideLabel(key: string): string {
  const [section, occurrence] = key.split("#");
  return occurrence && occurrence !== "1" ? `${section} (${occurrence})` : section;
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-[var(--app-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-[var(--app-text)]">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-[var(--app-muted)]">{hint}</p>}
    </div>
  );
}

export function TotalsTiles({ totals }: { totals: StatsTotals }) {
  const { t } = useLocale();
  const devices = Object.entries(totals.devices)
    .sort((a, b) => b[1] - a[1])
    .map(([device, count]) => `${device} ${Math.round((100 * count) / Math.max(totals.visits, 1))} %`)
    .join(" · ");
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <Tile label={t("stats.tile.visits")} value={String(totals.visits)} hint={devices || undefined} />
      <Tile label={t("stats.tile.visitors")} value={String(totals.visitors)} />
      <Tile
        label={t("stats.tile.reading")}
        value={formatDuration(totals.avgActiveMs)}
        hint={t("stats.tile.median", { value: formatDuration(totals.medianActiveMs) })}
      />
      <Tile label={t("stats.tile.reach")} value={`${totals.avgReachPct} %`} hint={t("stats.tile.reachHint")} />
      <Tile label={t("stats.tile.bounce")} value={`${totals.bouncePct} %`} hint={t("stats.tile.bounceHint")} />
    </div>
  );
}

/** One row per slide: a bar for the share of visits that read it, and the average time spent. */
export function SlideTable({ slides }: { slides: SlideStat[] }) {
  const { t } = useLocale();
  if (slides.length === 0) return <p className="text-sm text-[var(--app-muted)]">{t("stats.slides.empty")}</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--app-border)]">
      <table className="w-full text-left text-sm">
        <thead className="bg-[var(--app-panel)] text-xs uppercase tracking-wide text-[var(--app-muted)]">
          <tr>
            <th className="w-12 px-4 py-2 font-medium">#</th>
            <th className="px-4 py-2 font-medium">{t("stats.slides.slide")}</th>
            <th className="px-4 py-2 font-medium">{t("stats.slides.seen")}</th>
            <th className="whitespace-nowrap px-4 py-2 text-right font-medium">{t("stats.slides.avg")}</th>
          </tr>
        </thead>
        <tbody>
          {slides.map((slide) => {
            const low = slide.seenPct < LOW_SEEN_PCT || slide.avgMs < LOW_AVG_MS;
            return (
              <tr
                key={slide.key}
                className="border-t border-[var(--app-border)] hover:bg-[var(--app-panel)]"
                title={t("stats.slides.tooltip", {
                  slide: slideLabel(slide.key),
                  seen: slide.seenPct,
                  avg: formatDuration(slide.avgMs),
                })}
              >
                <td className="px-4 py-2 text-[var(--app-muted)]">{slide.position ?? "–"}</td>
                <td className="px-4 py-2">
                  <span className="text-[var(--app-text)]">{slideLabel(slide.key)}</span>
                  {slide.position === null && (
                    <span className="ml-2 text-xs text-[var(--app-muted)]">{t("stats.slides.removed")}</span>
                  )}
                  {low && (
                    <span className="ml-2 rounded border border-[var(--app-border)] px-1.5 py-0.5 text-xs text-[var(--app-muted)]">
                      {t("stats.slides.low")}
                    </span>
                  )}
                </td>
                <td className="w-1/2 px-4 py-2">
                  <div className="flex items-center gap-3">
                    <div className="h-2 flex-1 rounded-full bg-[var(--app-border)]">
                      <div
                        className="h-2 rounded-full bg-[var(--app-accent)]"
                        style={{ width: `${slide.seenPct}%` }}
                      />
                    </div>
                    <span className="w-12 text-right tabular-nums text-[var(--app-text)]">{slide.seenPct} %</span>
                  </div>
                </td>
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-[var(--app-text)]">
                  {slide.avgMs > 0 ? formatDuration(slide.avgMs) : "–"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
