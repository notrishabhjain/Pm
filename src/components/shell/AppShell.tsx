"use client";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, closestCorners, useDndMonitor, useDroppable, useSensor, useSensors,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { useTaskActions } from "@/lib/data/actions";
import { compareRank } from "@/lib/rank";
import { useReviewCount } from "@/lib/data/maybes";
import { usePhoneSync, useSyncNow } from "@/lib/data/phoneSync";
import { AutoEnrich } from "@/lib/data/enrich";
import { ago, syncSummary } from "@/lib/syncText";
import { domainOf, tzOf } from "@/lib/data/select";
import { deviceZone, fmtClock, fmtStamp, setDisplayTz, zoneLabel, zoneShort } from "@/lib/dates";
import { errorText } from "@/lib/data/store";
import type { Domain, Space, Task } from "@/lib/types";
import { useSession } from "../AuthGate";
import { useUi } from "./ui-state";
import { Button, cx, HealthDot, Menu } from "../ui";

// Panels that open on top of a page. They are fetched right after the page
// shows, so they are ready when opened but do not hold up the first screen.
const FollowUp = dynamic(() => import("../FollowUp").then((m) => m.FollowUp), { ssr: false });
const TaskDrawer = dynamic(() => import("../task/TaskDrawer").then((m) => m.TaskDrawer), { ssr: false });
const QuickAdd = dynamic(() => import("./QuickAdd").then((m) => m.QuickAdd), { ssr: false });
const CommandBar = dynamic(() => import("./CommandBar").then((m) => m.CommandBar), { ssr: false });
const AiPanel = dynamic(() => import("../ai/AiPanel").then((m) => m.AiPanel), { ssr: false });

/** What you act on. Everything else is one tap away under "More". */
const PRIMARY: [string, string, string][] = [
  ["/", "Today", "☀"], ["/inbox", "Inbox", "📥"], ["/tasks", "Tasks", "☑"], ["/calendar", "Calendar", "📅"],
];
const MORE: [string, string, string][] = [
  ["/plan", "Week plan", "🗓"], ["/portfolio", "Portfolio", "▦"], ["/commitments", "Commitments", "🤝"], ["/deliverables", "Deliverables", "📦"],
  ["/people", "People", "👥"], ["/notes", "Notes", "📝"], ["/review", "Weekly review", "🔁"], ["/routines", "Routines", "↻"], ["/okrs", "OKRs", "◎"], ["/reports", "Reports", "📊"],
];
const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

/** The frame of every signed-in screen, and the one drag-and-drop context (FR-DND-1). */
export function AppShell({ children }: { children: ReactNode }) {
  const { data, toasts, dismiss, error } = useStore();
  const { setCommandOpen, openQuickAdd, openAi } = useUi();
  const [dragging, setDragging] = useState<Task | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const pathname = usePathname();
  // every timestamp the app prints follows the profile's zone (India unless you change it)
  setDisplayTz(tzOf(data));
  const reviewCount = useReviewCount();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // theme follows the profile; remembered for the next first paint
  useEffect(() => {
    const t = data.profile?.theme;
    if (!t) return;
    localStorage.setItem("pm-theme", t);
    const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  }, [data.profile?.theme]);

  // keyboard: Ctrl/Cmd-K command bar, "q" quick add, "/" search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCommandOpen(true); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "q" || e.key === "n") { e.preventDefault(); openQuickAdd(); }
      if (e.key === "/") { e.preventDefault(); setCommandOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setCommandOpen, openQuickAdd]);

  useEffect(() => setNavOpen(false), [pathname]);

  // a reminder notification links to /?task=<id>: open that task
  const { openTask } = useUi();
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("task");
    if (id) openTask(id);
  }, [pathname, openTask]);

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners}
      onDragStart={(e: DragStartEvent) => setDragging((e.active.data.current?.task as Task) ?? null)}
      onDragEnd={() => setDragging(null)} onDragCancel={() => setDragging(null)}
      accessibility={{ screenReaderInstructions: { draggable: "Press space to pick up. Use the arrow keys to move, space to drop, Escape to cancel. Or use the Move to menu." } }}>
      <div className="flex min-h-screen">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
        <Sidebar open={navOpen} reviewCount={reviewCount} />
        {navOpen ? <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={() => setNavOpen(false)} /> : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b line bg-[var(--bg)]/90 px-3 py-2 backdrop-blur">
            <button type="button" className="rounded p-1.5 md:hidden" aria-label="Menu" onClick={() => setNavOpen((v) => !v)}>☰</button>
            <button type="button" onClick={() => setCommandOpen(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border line bg-[var(--panel)] px-3 py-1.5 text-left text-sm muted md:max-w-md">
              <span>🔍</span><span className="truncate">Search or ask AI…</span><kbd className="ml-auto hidden rounded border line px-1 text-[10px] sm:inline">Ctrl K</kbd>
            </button>
            {/* on a phone the round ＋ in the bottom bar adds; the header keeps its room for search */}
            <Button tone="primary" className="max-md:hidden" onClick={() => openQuickAdd()} aria-label="Quick add">＋ <span className="hidden sm:inline">Add</span></Button>
            <Button tone="ghost" onClick={() => openAi({ action: "command" })} aria-label="Ask AI">✨</Button>
            <PhoneSyncChip />
            <ZoneChip />
            <Bell />
          </header>
          <TimeZoneNotice />
          <AutoEnrich />
          {error ? <div role="alert" className="bg-red-50 px-4 py-2 text-sm text-red-800">Could not load your data: {error}</div> : null}
          <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-5 md:px-8 md:pb-10 md:pt-7">{children}</main>
        </div>
      </div>
      <BottomBar reviewCount={reviewCount} onMenu={() => setNavOpen((v) => !v)} />
      <DragOverlay dropAnimation={null}>
        {dragging ? <div className="panel max-w-sm truncate px-3 py-2 text-sm shadow-xl">{dragging.title}</div> : null}
      </DragOverlay>
      <TaskDrawer />
      <FollowUp />
      <QuickAdd />
      <CommandBar />
      <AiPanel />
      <div aria-live="polite" className="no-print fixed bottom-20 left-1/2 z-[60] md:bottom-4 flex -translate-x-1/2 flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={cx("flex items-center gap-3 rounded-lg px-4 py-2 text-sm shadow-lg", t.tone === "error" ? "bg-red-600 text-white" : "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900")}>
            <span>{t.text}</span>
            {t.undo ? <button type="button" className="font-semibold underline" onClick={() => { t.undo!(); dismiss(t.id); }}>Undo</button> : null}
            <button type="button" aria-label="Dismiss" className="opacity-70" onClick={() => dismiss(t.id)}>✕</button>
          </div>
        ))}
      </div>
    </DndContext>
  );
}

function SpaceDrop({ s, active }: { s: Space | null; active: boolean }) {
  const id = s ? `space:${s.id}` : "space:inbox";
  const { setNodeRef, isOver } = useDroppable({ id, data: { type: "space", spaceId: s?.id ?? null } });
  return (
    <Link ref={setNodeRef} href={s ? `/s/${s.id}` : "/inbox"}
      className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors", active ? "bg-brand-50 font-semibold text-brand-700 dark:bg-white/10 dark:text-white" : "text-[var(--ink)]/80 hover:bg-black/5 dark:hover:bg-white/5", isOver && "ring-2 ring-brand-500")}>
      {s ? <span className={cx("h-2.5 w-2.5 shrink-0", s.kind === "project" ? "rounded-sm" : "rounded-full")} style={{ background: s.colour }} aria-hidden /> : null}
      <span className="truncate">{s?.name ?? "Inbox"}</span>
      {s && s.kind === "project" ? <span className="ml-auto"><HealthDot h={s.health} /></span> : null}
    </Link>
  );
}

function NavItem({ href, label, icon, active, badge }: { href: string; label: string; icon: string; active: boolean; badge?: number }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined}
      className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors", active ? "bg-brand-50 font-semibold text-brand-700 dark:bg-white/10 dark:text-white" : "text-[var(--ink)]/80 hover:bg-black/5 dark:hover:bg-white/5")}>
      <span aria-hidden className="w-4 text-center">{icon}</span>{label}
      {badge ? <span className="ml-auto rounded-full bg-brand-600 px-1.5 py-px text-[10px] font-semibold text-white">{badge}</span> : null}
    </Link>
  );
}

function SpaceGroup({ title, domain, spaces, pathname }: { title: string; domain: Domain; spaces: Space[]; pathname: string }) {
  const router = useRouter();
  const projects = spaces.filter((s) => s.kind === "project");
  const areas = spaces.filter((s) => s.kind === "personal");
  return (
    <section aria-label={title} className="mt-5">
      <div className="mb-1 flex items-center justify-between px-2.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide muted">{title}</h2>
        <Menu label="＋" buttonClass="text-brand-600" align="left" items={[
          { label: "New project", onClick: () => router.push(`/portfolio?new=project&domain=${domain}`) },
          { label: "New area", onClick: () => router.push(`/portfolio?new=area&domain=${domain}`) },
        ]} />
      </div>
      <ul className="space-y-0.5">
        {[...projects, ...areas].map((s) => <li key={s.id}><SpaceDrop s={s} active={pathname === `/s/${s.id}`} /></li>)}
        {!spaces.length ? <li className="px-2.5 py-1 text-xs muted">Nothing here yet.</li> : null}
      </ul>
    </section>
  );
}

function Sidebar({ open, reviewCount }: { open: boolean; reviewCount: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data } = useStore();
  const { moveToSpace } = useTaskActions();
  const session = useSession();
  const spaces = data.spaces.filter((s) => !s.archived_at).sort(compareRank);
  const work = spaces.filter((s) => domainOf(s) === "work");
  const personal = spaces.filter((s) => domainOf(s) === "personal");
  const inMore = MORE.some(([href]) => isActive(pathname, href));
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(localStorage.getItem("pm-nav-more") === "1"); }, []);
  const moreOpen = more || inMore;

  // drop a task on a space in the sidebar to move it there (FR-DND-3)
  useDndMonitor({
    onDragEnd(e) {
      const over = e.over?.data.current;
      const task = e.active.data.current?.task as Task | undefined;
      if (!task || over?.type !== "space") return;
      void moveToSpace(task, over.spaceId as string | null);
    },
  });

  return (
    <nav aria-label="Main" className={cx("no-print fixed inset-y-0 left-0 z-30 w-64 shrink-0 overflow-y-auto border-r line bg-[var(--panel)] px-3 py-4 transition-transform md:sticky md:top-0 md:h-screen md:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
      <div className="mb-4 flex items-center gap-2 px-2.5">
        <img src="/icons/icon-192.png" alt="" className="h-6 w-6 rounded" />
        <span className="font-semibold">PM Workspace</span>
      </div>
      <ul className="space-y-0.5">
        {PRIMARY.map(([href, label, icon]) => (
          <li key={href}>
            {href === "/inbox"
              ? <InboxLink active={isActive(pathname, href)} count={reviewCount} />
              : <NavItem href={href} label={label} icon={icon} active={isActive(pathname, href)} />}
          </li>
        ))}
      </ul>
      {data.savedViews.filter((v) => v.pinned).length ? (
        <ul className="mt-1 space-y-0.5 pl-6">
          {data.savedViews.filter((v) => v.pinned).sort((a, b) => a.position - b.position).map((v) => (
            <li key={v.id}><Link href={`/tasks?view=${v.id}`} className="block truncate rounded-lg px-2 py-0.5 text-xs muted hover:bg-black/5">{v.name}</Link></li>
          ))}
        </ul>
      ) : null}

      <SpaceGroup title="Work" domain="work" spaces={work} pathname={pathname} />
      <SpaceGroup title="Personal" domain="personal" spaces={personal} pathname={pathname} />

      <div className="mt-5">
        <button type="button" aria-expanded={moreOpen} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm muted hover:bg-black/5"
          onClick={() => { const v = !more; setMore(v); localStorage.setItem("pm-nav-more", v ? "1" : "0"); }}>
          <span aria-hidden className="w-4 text-center text-xs">{moreOpen ? "▾" : "▸"}</span>More tools
        </button>
        {moreOpen ? (
          <ul className="mt-0.5 space-y-0.5">
            {MORE.map(([href, label, icon]) => <li key={href}><NavItem href={href} label={label} icon={icon} active={isActive(pathname, href)} /></li>)}
          </ul>
        ) : null}
      </div>

      <div className="mt-6 space-y-0.5 border-t line pt-3 text-sm">
        <NavItem href="/discarded" label="Discarded" icon="🗂" active={isActive(pathname, "/discarded") || isActive(pathname, "/trash")} />
        <NavItem href="/settings" label="Settings" icon="⚙" active={isActive(pathname, "/settings")} />
        <button type="button" className="block w-full rounded-lg px-2.5 py-1.5 pl-9 text-left text-sm muted hover:bg-black/5" onClick={async () => { await supabase.auth.signOut({ scope: "local" }); router.replace("/login"); }}>
          Sign out
        </button>
        <p className="truncate px-2.5 pt-1 text-[11px] muted">{session?.user.email}</p>
      </div>
    </nav>
  );
}

/** Phone: the four things you reach for, and Add in the middle. */
function BottomBar({ reviewCount, onMenu }: { reviewCount: number; onMenu: () => void }) {
  const pathname = usePathname();
  const { openQuickAdd } = useUi();
  const item = (href: string, label: string, icon: string, badge?: number) => (
    <Link href={href} aria-current={isActive(pathname, href) ? "page" : undefined}
      className={cx("relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", isActive(pathname, href) ? "font-semibold text-brand-600" : "muted")}>
      <span aria-hidden className="text-lg leading-none">{icon}</span>{label}
      {badge ? <span className="absolute right-[22%] top-1 rounded-full bg-brand-600 px-1 text-[9px] font-semibold text-white">{badge}</span> : null}
    </Link>
  );
  return (
    <nav aria-label="Quick" className="no-print fixed inset-x-0 bottom-0 z-30 flex items-end border-t line bg-[var(--panel)] pb-[env(safe-area-inset-bottom)] md:hidden">
      {item("/", "Today", "☀")}
      {item("/inbox", "Inbox", "📥", reviewCount)}
      <button type="button" aria-label="Add" onClick={() => openQuickAdd()} className="mx-1 mb-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-600 text-2xl text-white shadow-lg">＋</button>
      {item("/tasks", "Tasks", "☑")}
      <button type="button" onClick={onMenu} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] muted"><span aria-hidden className="text-lg leading-none">☰</span>Menu</button>
    </nav>
  );
}

/** The phone link at a glance. One click reconciles both sides, so nobody waits for a timer. */
function PhoneSyncChip() {
  const { toast } = useStore();
  const status = usePhoneSync();
  const sync = useSyncNow();
  const s = status.data;
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(i); }, []);
  if (!s || (!s.connected && !s.paused)) return null;
  const busy = sync.isPending;
  const label = s.paused ? "Phone sync paused" : busy ? "Syncing…" : s.waiting ? `${s.waiting} waiting for phone` : "Phone in sync";
  const run = () => {
    if (s.paused) { window.location.assign("/settings?tab=sync"); return; }
    sync.mutate(undefined, {
      onSuccess: (r) => toast({ text: syncSummary(r), tone: "ok" }),
      onError: (e) => toast({ text: errorText(e), tone: "error" }),
    });
  };
  return (
    <button type="button" onClick={run} disabled={busy} aria-label={`${label}. Last phone sync ${ago(s.last_phone_sync)}. Press to sync now.`}
      title={`Last phone sync: ${ago(s.last_phone_sync)}. Press to sync now.`}
      className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-lg border line bg-[var(--panel)] px-2 py-1 text-xs font-medium", busy && "opacity-70")}>
      <span aria-hidden className={cx(busy && "animate-spin")}>{s.paused ? "⏸" : "⟳"}</span>
      <span className={cx("max-sm:hidden", s.waiting && !s.paused ? "text-amber-700 dark:text-amber-300" : "")}>{label}</span>
      {s.waiting && !s.paused ? <span className="font-semibold text-amber-700 sm:hidden dark:text-amber-300">{s.waiting}</span> : null}
      <span className="hidden muted lg:inline">· {ago(s.last_phone_sync)}</span>
    </button>
  );
}

/** The zone every time in the app follows, always visible, so it is never a guess. */
function ZoneChip() {
  const { data } = useStore();
  const tz = tzOf(data);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(i); }, []);
  return (
    <Link href="/settings" title={`${zoneLabel(tz, now)}. Change in Settings.`} aria-label={`Time zone ${zoneLabel(tz, now)}`}
      className="hidden shrink-0 items-center gap-1 rounded-lg border line bg-[var(--panel)] px-2 py-1 text-xs font-medium sm:inline-flex">
      <span aria-hidden>🕒</span>{fmtClock(now, tz)} <span className="muted">{zoneShort(tz)}</span>
    </Link>
  );
}

/** If this device is on another zone, say so once and let the user choose. */
function TimeZoneNotice() {
  const { data, reload, toast } = useStore();
  const session = useSession();
  const tz = tzOf(data);
  const dev = deviceZone();
  const key = `pm-tz-ok:${dev}:${tz}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => { setHidden(!!localStorage.getItem(key)); }, [key]);
  const same = !dev || dev === tz || (tz === "Asia/Kolkata" && dev === "Asia/Calcutta");
  if (hidden || same || !data.profile) return null;
  const keep = () => { localStorage.setItem(key, "1"); setHidden(true); };
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-amber-700 dark:bg-amber-950/30">
      <span className="min-w-0 flex-1 sm:hidden">This device: <strong>{dev}</strong> · PM: <strong>{zoneShort(tz)}</strong></span>
      <span className="hidden min-w-0 flex-1 sm:inline">This device is set to <strong>{dev}</strong>, but PM is using <strong>{zoneLabel(tz)}</strong>. Due times, reminders and briefs follow PM&apos;s zone.</span>
      <Button size="sm" tone="primary" onClick={keep}>Keep {zoneShort(tz)}</Button>
      <Button size="sm" aria-label="Use this device's zone" onClick={async () => {
        const { error } = await supabase.from("pm_profile").update({ time_zone: dev }).eq("owner", session?.user.id ?? "");
        if (error) { toast({ text: errorText(error), tone: "error" }); return; }
        await reload();
      }}><span className="sm:hidden">Use {dev}</span><span className="hidden sm:inline">Use this device&apos;s zone</span></Button>
    </div>
  );
}

function InboxLink({ active, count }: { active: boolean; count: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: "space:inbox", data: { type: "space", spaceId: null } });
  return (
    <Link ref={setNodeRef} href="/inbox" aria-current={active ? "page" : undefined}
      className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors", active ? "bg-brand-50 font-semibold text-brand-700 dark:bg-white/10 dark:text-white" : "text-[var(--ink)]/80 hover:bg-black/5 dark:hover:bg-white/5", isOver && "ring-2 ring-brand-500")}>
      <span aria-hidden className="w-4 text-center">📥</span>Inbox
      {count ? <span className="ml-auto rounded-full bg-brand-600 px-1.5 py-px text-[10px] font-semibold text-white">{count}</span> : null}
    </Link>
  );
}

function Bell() {
  const { data, reload } = useStore();
  const { openTask } = useUi();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const unread = data.notifications.filter((n) => !n.read_at && new Date(n.fire_at) <= new Date());
  return (
    <div className="relative">
      <Button tone="ghost" aria-label={`Notifications, ${unread.length} unread`} onClick={() => setOpen((v) => !v)}>
        🔔{unread.length ? <span className="rounded-full bg-red-600 px-1.5 text-[10px] text-white">{unread.length}</span> : null}
      </Button>
      {open ? (
        <div className="absolute right-0 z-30 mt-1 w-80 rounded-lg border line bg-[var(--panel)] shadow-xl">
          <div className="flex items-center justify-between border-b line px-3 py-2 text-sm font-semibold">
            Notifications
            <button type="button" className="text-xs font-normal text-brand-600" onClick={async () => { await supabase.rpc("pm_notifications_read", { p_id: null }); await reload(); }}>Mark all read</button>
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {data.notifications.filter((n) => new Date(n.fire_at) <= new Date()).slice(0, 40).map((n) => (
              <li key={n.id}>
                <button type="button" className={cx("block w-full px-3 py-2 text-left text-sm hover:bg-black/5", !n.read_at && "font-medium")} onClick={async () => {
                  await supabase.rpc("pm_notifications_read", { p_id: n.id });
                  if (n.entity_type === "task" && n.entity_id) openTask(n.entity_id);
                  else if (n.url) router.push(n.url);
                  setOpen(false);
                  void reload();
                }}>
                  <span className="block truncate">{n.title}</span>
                  <span className="block text-xs font-normal muted">{n.body ?? ""} · {fmtStamp(n.fire_at)}</span>
                </button>
              </li>
            ))}
            {!data.notifications.length ? <li className="px-3 py-6 text-center text-sm muted">Nothing yet.</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
