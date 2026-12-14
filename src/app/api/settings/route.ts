import { audit } from "@/lib/services/base";
import { handle, parseBody, requireApiAdmin, requireApiUser } from "@/lib/auth/guard";
import { getSettings, saveSettings } from "@/lib/services/settings";
import { settingsSchema } from "@/lib/validators";

export const GET = handle(async () => {
  await requireApiUser();
  return getSettings();
});
export const PUT = handle(async (req: Request) => {
  const admin = await requireApiAdmin();
  const b = await parseBody(req, settingsSchema);
  await saveSettings({ ...(await getSettings()), ...b });
  await audit(admin, "settings.update", "settings", "general", "System settings updated");
  return { ok: true };
});
