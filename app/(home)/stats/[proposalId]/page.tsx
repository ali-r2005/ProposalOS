import ProposalStatsView from "@/components/stats/ProposalStatsView";

export default async function ProposalStatsPage({
  params,
  searchParams,
}: {
  params: Promise<{ proposalId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { proposalId } = await params;
  const { version } = await searchParams;
  return <ProposalStatsView proposalId={proposalId} initialVersionId={typeof version === "string" ? version : ""} />;
}
