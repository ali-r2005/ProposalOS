import TryTemplate from "@/components/TryTemplate";

/** See a template's slides filled from a real record. Nothing is saved. */
export default async function TryTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TryTemplate key={id} templateId={id} />;
}
