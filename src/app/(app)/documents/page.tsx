import { requirePage } from "@/lib/page-guard";
import { PageHeader } from "@/components/ui/states";
import { DocumentQueue } from "./queue";

export const metadata = { title: "Document Verification" };

export default async function DocumentsPage() {
  await requirePage("documents.view");
  return (
    <>
      <PageHeader title="Document Verification" description="Review uploaded documents and track what is still missing" />
      <DocumentQueue />
    </>
  );
}
