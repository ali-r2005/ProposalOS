import ProposalStatsView from "@/components/stats/ProposalStatsView";

export default async function ProposalStatsPage({ params }: { params: Promise<{ proposalId: string }> }) {
  const { proposalId } = await params;
  return <ProposalStatsView proposalId={proposalId} />;
}
