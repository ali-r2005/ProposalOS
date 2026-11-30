"use client";

import StatsOverview from "@/components/stats/StatsOverview";
import { useLocale } from "@/components/LocaleProvider";

export default function StatsPage() {
  const { t } = useLocale();
  return (
    <div>
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">{t("stats.title")}</h1>
        <p className="mt-3 text-[var(--app-muted)]">{t("stats.subtitle")}</p>
      </header>
      <StatsOverview />
    </div>
  );
}
