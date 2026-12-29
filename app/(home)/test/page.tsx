"use client";

import TestWorkbench from "@/components/test/TestWorkbench";
import { useLocale } from "@/components/LocaleProvider";

/** A page for trying the CRM-to-slides workflow. Nothing on it is saved. */
export default function TestPage() {
  const { t } = useLocale();
  return (
    <div>
      <div role="note" className="mb-6 rounded-xl border-2 border-dashed border-amber-500 bg-amber-500/10 px-5 py-4">
        <p className="font-bold">🧪 {t("test.banner")}</p>
        <p className="mt-1 text-sm text-[var(--app-muted)]">{t("test.bannerDetail")}</p>
      </div>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">{t("test.title")}</h1>
      <TestWorkbench />
    </div>
  );
}
