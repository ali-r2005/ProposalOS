"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "@/components/LocaleProvider";

/** Asks before leaving a page whose last changes aren't saved. */
export default function LeaveDialog(props: {
  /** Whether everything could be saved. */
  onSave: () => Promise<boolean>;
  onLeave: () => void;
  onStay: () => void;
}) {
  const { t } = useLocale();
  const main = useRef<HTMLButtonElement>(null);
  const isOpen = useRef(true);
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    isOpen.current = true;
    main.current?.focus();
    return () => void (isOpen.current = false);
  }, []);

  async function saveAndLeave() {
    setIsSaving(true);
    setHasFailed(false);
    const isSaved = await props.onSave();
    // "Stay" was chosen meanwhile.
    if (!isOpen.current) return;
    if (isSaved) return props.onLeave();
    setIsSaving(false);
    setHasFailed(true);
  }

  const secondary = "rounded-lg border border-[var(--app-border)] px-3 py-2 text-sm font-medium hover:border-[var(--app-accent)] disabled:opacity-40";
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-6"
      onKeyDown={(event) => event.key === "Escape" && props.onStay()}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="leave-title"
        aria-describedby="leave-text"
        className="w-full max-w-md rounded-2xl border border-[var(--app-border)] bg-[var(--app-panel)] p-6"
      >
        <h2 id="leave-title" className="text-base font-semibold">{t("leave.title")}</h2>
        <p id="leave-text" className="mt-2 text-sm text-[var(--app-muted)]">{t("leave.text")}</p>
        {hasFailed && <p role="alert" className="mt-3 text-sm text-red-400">{t("leave.failed")}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={props.onStay} className={secondary}>{t("leave.stay")}</button>
          <button type="button" onClick={props.onLeave} disabled={isSaving} className={secondary}>{t("leave.discard")}</button>
          <button
            ref={main}
            type="button"
            onClick={() => void saveAndLeave()}
            // Not `disabled`, which would lose the focus, and Escape with it.
            aria-disabled={isSaving}
            className={`rounded-lg bg-[var(--app-accent)] px-4 py-2 text-sm font-semibold text-white ${isSaving ? "pointer-events-none opacity-60" : ""}`}
          >
            {isSaving ? t("leave.saving") : t("leave.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
