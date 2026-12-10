import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import { InquiryList } from "./inquiry-list";

export const metadata = { title: "Inquiries" };

export default async function InquiriesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const user = await requirePage("inquiry.view");
  const sp = await searchParams;
  return (
    <>
      <PageHeader
        title="Inquiries" description="Search, filter and manage customer inquiries"
        actions={can(user, "inquiry.create") && <Button asChild><Link href="/inquiries/new"><Plus className="h-4 w-4" /> New inquiry</Link></Button>}
      />
      <InquiryList initialQ={sp.q ?? ""} initialStatus={sp.status ?? ""} isAdmin={user.role === "ADMIN"} canArchive={can(user, "inquiry.archive")} />
    </>
  );
}
