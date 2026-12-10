import { requirePage } from "@/lib/page-guard";
import { PageHeader } from "@/components/ui/states";
import { AgentManager } from "./agent-manager";

export const metadata = { title: "Agent Management" };

export default async function AgentsPage() {
  await requirePage(null, { admin: true });
  return (
    <>
      <PageHeader title="Agent Management" description="Create agents, activate or deactivate them and control exactly what each can do" />
      <AgentManager />
    </>
  );
}
