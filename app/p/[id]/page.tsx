import PublicProposalView from "@/components/PublicProposalView";

/** Link params passed on to the API calls; anything else in the URL is dropped. */
const LINK_PARAMS = ["expires", "sig", "v", "ref", "rsig", "dealId"] as const;

/**
 * Public, unauthenticated proposal view — the link sent to a lead in email.
 * Access is controlled entirely by the `expires`/`sig` query params (see
 * lib/share/link.ts and app/api/proposals/[id]/share/route.ts), not a login.
 * `ref`/`rsig` (signed CRM reference) and legacy `dealId` are only used to
 * credit the view (see app/api/proposals/[id]/views).
 */
export default async function PublicProposalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const search = await searchParams;
  const query = new URLSearchParams();
  for (const name of LINK_PARAMS) {
    const value = search[name];
    if (typeof value === "string" && value) query.set(name, value);
  }
  return (
    <PublicProposalView
      proposalId={id}
      expires={query.get("expires") ?? undefined}
      sig={query.get("sig") ?? undefined}
      version={query.get("v") ?? undefined}
      query={query.toString()}
    />
  );
}
