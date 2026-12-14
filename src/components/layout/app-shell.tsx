"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as D from "@radix-ui/react-dialog";
import {
  LayoutDashboard, FileText, FileCheck2, ClipboardList, MailCheck, Send, TrendingUp, Wallet, Users, HandCoins, Settings, Landmark, CalendarClock, PhoneCall, MapPin,
  Menu as MenuIcon, Bell, Search, ChevronRight, LogOut, PanelLeftClose, PanelLeftOpen, ChevronDown, X, CheckCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/dropdown";
import { api } from "@/lib/api-client";
import { fmtDate } from "@/lib/dates";
import { Badge } from "@/components/ui/badge";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard, FileText, FileCheck2, ClipboardList, MailCheck, Send, TrendingUp, Wallet, Users, HandCoins, Settings, Landmark, CalendarClock, PhoneCall, MapPin,
};
export type NavEntry = { href: string; icon: string; key: string; label: string };
type ShellUser = { name: string; email: string; role: string };

const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

function NavList({ nav, collapsed, onNavigate }: { nav: NavEntry[]; collapsed?: boolean; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {nav.map((n) => {
        const Icon = ICONS[n.icon] ?? FileText;
        const active = path === n.href || path.startsWith(n.href + "/");
        return (
          <Link
            key={n.key} href={n.href} onClick={onNavigate} title={collapsed ? n.label : undefined} aria-current={active ? "page" : undefined}
            className={cn("group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors", active ? "bg-indigo-50 text-indigo-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900", collapsed && "justify-center px-2")}
          >
            <Icon className={cn("h-5 w-5 shrink-0", active ? "text-indigo-700" : "text-slate-400 group-hover:text-slate-600")} />
            {!collapsed && <span className="truncate">{n.label}</span>}
            {!collapsed && active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-indigo-600" />}
          </Link>
        );
      })}
    </nav>
  );
}

type Notif = { id: string; kind: string; title: string; body: string; link: string; date: string; read: boolean };

function Notifications() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: Notif[]; unread: number } | null>(null);
  const load = () => api<{ items: Notif[]; unread: number }>("/api/notifications").then(setData).catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 120_000);
    return () => clearInterval(t);
  }, []);
  const tone = (k: string) => (k === "overdue" ? "red" : k === "due_today" ? "orange" : k === "fee_update" ? "indigo" : "blue");
  return (
    <Menu open={open} onOpenChange={(o) => { setOpen(o); if (o) load(); }}>
      <MenuTrigger asChild>
        <button aria-label="Notifications" className="relative grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100">
          <Bell className="h-5 w-5" />
          {!!data?.unread && <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{data.unread > 9 ? "9+" : data.unread}</span>}
        </button>
      </MenuTrigger>
      <MenuContent className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <span className="text-sm font-semibold">Notifications</span>
          {!!data?.unread && (
            <button className="flex items-center gap-1 text-xs font-medium text-indigo-700" onClick={async () => { await api("/api/notifications", { method: "POST", json: { ids: "all" } }); load(); }}>
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {!data?.items.length && <p className="px-4 py-8 text-center text-sm text-slate-500">You&apos;re all caught up.</p>}
          {data?.items.map((n) => (
            <MenuItem key={n.id} className={cn("items-start rounded-none border-b border-slate-50 px-4 py-3", !n.read && "bg-indigo-50/50")}
              onSelect={async () => { if (!n.read) await api("/api/notifications", { method: "POST", json: { ids: [n.id] } }).catch(() => {}); router.push(n.link); load(); }}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><Badge tone={tone(n.kind)}>{n.kind.replace("_", " ")}</Badge><span className="text-xs text-slate-400">{fmtDate(n.date)}</span></div>
                <p className="mt-1 truncate text-sm font-medium text-slate-900">{n.title}</p>
                <p className="text-xs text-slate-500">{n.body}</p>
              </div>
            </MenuItem>
          ))}
        </div>
      </MenuContent>
    </Menu>
  );
}

function Breadcrumbs({ nav }: { nav: NavEntry[] }) {
  const path = usePathname();
  const parts = path.split("/").filter(Boolean);
  const first = nav.find((n) => n.href === "/" + parts[0]);
  const crumbs = [{ label: "Home", href: "/dashboard" }];
  if (parts[0] && parts[0] !== "dashboard") {
    crumbs.push({ label: first?.label ?? parts[0], href: "/" + parts[0] });
    if (parts[1]) crumbs.push({ label: parts[1] === "new" ? "New" : "Details", href: path });
  } else crumbs.push({ label: "Dashboard", href: "/dashboard" });
  return (
    <ol className="flex min-w-0 items-center gap-1 overflow-hidden text-sm text-slate-500" aria-label="Breadcrumb">
      {crumbs.map((c, i) => (
        <li key={c.href + i} className={cn("flex min-w-0 items-center gap-1", i < crumbs.length - 1 && "hidden sm:flex")}>
          {i > 0 && <ChevronRight className="hidden h-3.5 w-3.5 sm:block" />}
          {i === crumbs.length - 1 ? <span className="truncate font-medium text-slate-900">{c.label}</span> : <Link href={c.href} className="hover:text-slate-900">{c.label}</Link>}
        </li>
      ))}
    </ol>
  );
}

export function AppShell({ user, nav, company, children }: { user: ShellUser; nav: NavEntry[]; company: string; children: React.ReactNode }) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const canSearch = nav.some((n) => n.key === "inquiry");
  const path = usePathname();
  const drawer = drawerPath === path;
  const setDrawer = (o: boolean) => setDrawerPath(o ? path : null);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }
  const submitSearch = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    router.push(q ? `/inquiries?q=${encodeURIComponent(q)}` : "/inquiries");
    setSearchOpen(false);
  };

  return (
    <div className="flex min-h-dvh">
      {/* desktop sidebar */}
      <aside className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex", collapsed ? "w-[72px]" : "w-64")}>
        <div className={cn("flex h-16 items-center border-b border-slate-100 px-4", collapsed && "justify-center px-2")}><Logo name={company} compact={collapsed} /></div>
        <NavList nav={nav} collapsed={collapsed} />
        <div className="border-t border-slate-100 p-3">
          <button onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100", collapsed && "justify-center px-2")}>
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <><PanelLeftClose className="h-5 w-5" /> Collapse</>}
          </button>
        </div>
      </aside>

      {/* mobile drawer */}
      <D.Root open={drawer} onOpenChange={setDrawer}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl focus:outline-none lg:hidden">
            <D.Title className="sr-only">Navigation</D.Title>
            <D.Description className="sr-only">Main navigation menu</D.Description>
            <div className="flex h-16 items-center justify-between border-b border-slate-100 px-4">
              <Logo name={company} />
              <D.Close aria-label="Close menu" className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></D.Close>
            </div>
            <NavList nav={nav} onNavigate={() => setDrawer(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur sm:gap-3 sm:px-5">
          <button onClick={() => setDrawer(true)} aria-label="Open menu" className="grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"><MenuIcon className="h-5 w-5" /></button>
          <div className="lg:hidden"><Logo name={company} compact /></div>
          <div className="hidden lg:block"><button onClick={() => setCollapsed((c) => !c)} aria-label="Toggle sidebar" className="grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><MenuIcon className="h-5 w-5" /></button></div>
          <div className="min-w-0 flex-1"><Breadcrumbs nav={nav} /></div>
          {canSearch && (
            <>
              <form onSubmit={submitSearch} role="search" className="relative hidden md:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input name="q" aria-label="Search inquiries" placeholder="Search inquiries…" className="h-10 w-56 rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 lg:w-72" />
              </form>
              <button onClick={() => setSearchOpen(true)} aria-label="Search" className="grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 md:hidden"><Search className="h-5 w-5" /></button>
            </>
          )}
          <Notifications />
          <Menu>
            <MenuTrigger asChild>
              <button aria-label="Account menu" className="flex items-center gap-2.5 rounded-lg p-1 pr-2 hover:bg-slate-100">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-indigo-700 text-xs font-semibold text-white">{initials(user.name)}</span>
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block max-w-32 truncate text-sm font-medium text-slate-900">{user.name}</span>
                  <span className="block text-xs capitalize text-slate-500">{user.role.toLowerCase()}</span>
                </span>
                <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
              </button>
            </MenuTrigger>
            <MenuContent>
              <div className="px-2.5 py-2"><p className="truncate text-sm font-medium text-slate-900">{user.name}</p><p className="truncate text-xs text-slate-500">{user.email}</p><Badge tone="indigo" className="mt-2">{user.role}</Badge></div>
              <MenuSeparator />
              <MenuItem onSelect={logout} className="text-red-600 data-[highlighted]:bg-red-50"><LogOut className="h-4 w-4" /> Log out</MenuItem>
            </MenuContent>
          </Menu>
        </header>

        {searchOpen && (
          <div className="border-b border-slate-200 bg-white p-3 md:hidden">
            <form onSubmit={submitSearch} role="search" className="flex gap-2">
              <input ref={searchRef} name="q" aria-label="Search inquiries" placeholder="Search inquiries…" className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
              <button type="button" onClick={() => setSearchOpen(false)} className="rounded-lg px-3 text-sm text-slate-500">Cancel</button>
            </form>
          </div>
        )}
        <main className="min-w-0 flex-1 p-3 sm:p-5 lg:p-6"><div className="mx-auto w-full max-w-[1400px]">{children}</div></main>
      </div>
    </div>
  );
}
