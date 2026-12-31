"use client";

import { useEffect, useState } from "react";
import { useLocale } from "@/components/LocaleProvider";

const SHOWN_MS = 6000;

/** Copies a request that tells any AI app with the ProposalOS connector which
 *  proposal to change. Without its name: that is in the client's language, not
 *  always the one of the request. */
export default function CopyForAi({ proposalId, onCopy }: { proposalId: string; onCopy?: () => void }) {
  const { t } = useLocale();
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) return;
    const hide = window.setTimeout(() => setIsCopied(false), SHOWN_MS);
    return () => window.clearTimeout(hide);
  }, [isCopied]);

  async function copy() {
    const request = t("ai.request", { id: proposalId, link: `${window.location.origin}/proposal/${proposalId}` });
    onCopy?.();
    try {
      await navigator.clipboard.writeText(request);
      setIsCopied(true);
    } catch {
      window.prompt(t("ai.copyByHand"), request);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => void copy()}
        title={t("ai.hint")}
        className="whitespace-nowrap rounded-lg border border-[var(--app-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--app-accent)]"
      >
        {isCopied ? t("ai.copied") : t("ai.button")}
      </button>
      {isCopied && (
        <p
          role="status"
          className="absolute right-0 top-full z-40 mt-2 w-72 rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-4 py-3 text-sm shadow-lg"
        >
          {t("ai.next")}
        </p>
      )}
    </div>
  );
}
