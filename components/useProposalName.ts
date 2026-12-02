"use client";

import { useCallback, useEffect, useState } from "react";
import { http } from "@/lib/utils/http";
import { useLocale } from "@/components/LocaleProvider";

interface ProposalMeta {
  id: string;
  title: string | null;
  createdAt: string;
}

export interface EditableProposalName {
  /** What headers show: the title, or the "Untitled — {date}" fallback. */
  name: string;
  /** The saved title itself (null when the proposal has none). */
  title: string | null;
  /** True once the metadata is loaded, so the name can be edited. */
  loaded: boolean;
  /** Saves a new title (empty clears it). Throws when the save fails. */
  rename: (title: string) => Promise<void>;
  /** Loads the name again (after something else changed it). */
  reload: () => void;
}

/**
 * The display name for a proposal, plus a way to rename it.
 *
 * Falls back to the same "Untitled — {date}" label the history list uses, and
 * to the raw id if the lookup fails outright — a header must always render
 * something, and the id is still better than an empty line.
 */
export function useEditableProposalName(proposalId: string): EditableProposalName {
  const { t } = useLocale();
  const [meta, setMeta] = useState<ProposalMeta | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setFailed(false);
    http
      .get<{ proposal?: ProposalMeta }>(`/api/proposals/${proposalId}/meta`)
      .then(({ data }) => {
        if (active && data.proposal) setMeta(data.proposal);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [proposalId, revision]);

  const reload = useCallback(() => setRevision((n) => n + 1), []);

  const rename = useCallback(
    async (title: string) => {
      const { data } = await http.patch<{ proposal?: ProposalMeta }>(`/api/proposals/${proposalId}/meta`, { title });
      if (data.proposal) setMeta(data.proposal);
    },
    [proposalId]
  );

  let name = "";
  if (failed) name = proposalId;
  else if (meta?.title) name = meta.title;
  else if (meta) {
    // Same format as the history list, so an untitled proposal reads
    // identically wherever it appears.
    name = t("history.untitled", {
      date: new Date(meta.createdAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    });
  }

  return { name, title: meta?.title ?? null, loaded: meta !== null, rename, reload };
}

/** The display name for a proposal, for headers that only show it. */
export function useProposalName(proposalId: string): string {
  return useEditableProposalName(proposalId).name;
}
