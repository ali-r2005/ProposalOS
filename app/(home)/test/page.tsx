import { redirect } from "next/navigation";

/** The old TEST page: each template now has its own "Try this template" page. */
export default async function TestPage({ searchParams }: { searchParams: Promise<{ template?: string | string[] }> }) {
  const { template } = await searchParams;
  redirect(typeof template === "string" && template ? `/templates/${encodeURIComponent(template)}/try` : "/");
}
