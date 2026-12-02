"use client";

import { useRef } from "react";
import { useProposalViewTracker } from "@/components/useProposalViewTracker";

export default function PublicProposalView({
  proposalId,
  expires,
  sig,
  version,
  query,
}: {
  proposalId: string;
  expires?: string;
  sig?: string;
  /** Version the link opens (signed into `sig`). */
  version?: string;
  /** The link's own query string (expiry, signature, optional CRM reference). */
  query: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const valid = Boolean(expires && sig);
  useProposalViewTracker(iframeRef, proposalId, query, valid);

  if (!valid) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#333] text-center text-white">
        <p className="text-sm">This link is missing or malformed.</p>
      </div>
    );
  }

  const src =
    `/api/proposals/${proposalId}?expires=${encodeURIComponent(expires!)}&sig=${encodeURIComponent(sig!)}` +
    (version ? `&v=${encodeURIComponent(version)}` : "");

  return (
    <div className="h-screen bg-[#333]">
      <iframe ref={iframeRef} title="Proposal" src={src} className="block h-full w-full border-0" />
    </div>
  );
}
