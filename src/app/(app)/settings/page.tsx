import { requirePage } from "@/lib/page-guard";
import { PageHeader } from "@/components/ui/states";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requirePage(null, { admin: true });
  return (
    <>
      <PageHeader title="Settings" description="Labels, payment options and reminder windows" />
      <SettingsForm />
    </>
  );
}
