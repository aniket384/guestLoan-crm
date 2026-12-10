"use client";
import * as M from "@radix-ui/react-dropdown-menu";
import { cn } from "@/lib/utils";

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;
export const MenuContent = ({ className, ...p }: React.ComponentProps<typeof M.Content>) => (
  <M.Portal>
    <M.Content align="end" sideOffset={8} className={cn("z-50 min-w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg", className)} {...p} />
  </M.Portal>
);
export const MenuItem = ({ className, ...p }: React.ComponentProps<typeof M.Item>) => (
  <M.Item className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm text-slate-700 outline-none data-[highlighted]:bg-slate-100", className)} {...p} />
);
export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-slate-100" />;
export const MenuLabel = M.Label;
