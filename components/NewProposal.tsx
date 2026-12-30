"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ProposalForm from "@/components/ProposalForm";
import { useLocale } from "@/components/LocaleProvider";
import { http, toErrorMessage } from "@/lib/utils/http";

/** The server waits for the CRM and the AI, up to a minute. */
const TIMEOUT_MS = 65_000;

/**
 * Opened with a record in its address (a CRM button), this page creates the
 * proposal at once and goes to it. The form only shows when there is no record,
 * or when the template can't be filled from one.
 */
export default function NewProposal({ templateId }: { templateId: string }) {
  const { t } = useLocale();
  const router = useRouter();
  const query = useSearchParams().toString();
  const [showForm, setShowForm] = useState(!query);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const create = useCallback(async () => {
    setError(null);
    try {
      const { data } = await http.post<{ proposalId: string | null }>(
        `/api/templates/${encodeURIComponent(templateId)}/records`,
        Object.fromEntries(new URLSearchParams(query)),
        { timeout: TIMEOUT_MS }
      );
      // `replace`: going back must not create a second proposal.
      if (data.proposalId) router.replace(`/proposal/${data.proposalId}`);
      else setShowForm(true);
    } catch (err) {
      setError(toErrorMessage(err, t("new.failed")));
    }
  }, [templateId, query, router, t]);

  useEffect(() => {
    // Once per visit: a second run would create the proposal twice.
    if (showForm || started.current) return;
    started.current = true;
    void create();
  }, [showForm, create]);

  if (showForm) return <ProposalForm templateId={templateId} />;
  if (error) {
    return (
      <div role="alert">
        <p className="font-medium">{t("new.failed")}</p>
        <p className="mt-1 text-sm text-[var(--app-muted)]">{error}</p>
        <button
          type="button"
          onClick={() => void create()}
          className="mt-4 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-sm font-medium text-white"
        >
          {t("new.retry")}
        </button>
      </div>
    );
  }
  return (
    <div role="status">
      <p className="animate-pulse text-lg font-medium">{t("new.creating")}</p>
      <p className="mt-1 text-sm text-[var(--app-muted)]">{t("new.creatingHint")}</p>
    </div>
  );
}
