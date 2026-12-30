import { redirect } from "next/navigation";
import ProposalDesignEditor from "@/components/ProposalDesignEditor";
import { VISUAL_EDITOR_ENABLED } from "@/lib/features";

export default async function ProposalDesignPage({
  params,
}: {
  params: Promise<{ proposalId: string }>;
}) {
  const { proposalId } = await params;
  // Old links and bookmarks land on the Edit page while the editor is hidden.
  if (!VISUAL_EDITOR_ENABLED) redirect(`/proposal/${proposalId}/edit`);
  return <ProposalDesignEditor proposalId={proposalId} />;
}
