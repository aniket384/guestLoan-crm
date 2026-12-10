import { handle, requireApiUser } from "@/lib/auth/guard";
import { dashboardData } from "@/lib/services/dashboard";

export const GET = handle(async () => dashboardData(await requireApiUser()));
