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
import { btn, Button, cx, HealthDot, Icon, IconButton, Menu, SpaceDot, type IconName } from "../ui";

// Panels that open on top of a page. They are fetched right after the page
// shows, so they are ready when opened but do not hold up the first screen.
const FollowUp = dynamic(() => import("../FollowUp").then((m) => m.FollowUp), { ssr: false });
const TaskDrawer = dynamic(() => import("../task/TaskDrawer").then((m) => m.TaskDrawer), { ssr: false });
const QuickAdd = dynamic(() => import("./QuickAdd").then((m) => m.QuickAdd), { ssr: false });
const CommandBar = dynamic(() => import("./CommandBar").then((m) => m.CommandBar), { ssr: false });
const AiPanel = dynamic(() => import("../ai/AiPanel").then((m) => m.AiPanel), { ssr: false });

/** What you act on. Everything else is one tap away under "More". */
const PRIMARY: [string, string, IconName][] = [
  ["/", "Today", "house"], ["/inbox", "Inbox", "inbox"], ["/tasks", "Tasks", "square-check"], ["/calendar", "Calendar", "calendar"],
];
const MORE: [string, string, IconName][] = [
  ["/plan", "Week plan", "calendar-days"], ["/portfolio", "Portfolio", "layout-grid"], ["/commitments", "Commitments", "flag"], ["/deliverables", "Deliverables", "package"],
  ["/people", "People", "users"], ["/notes", "Notes", "file-text"], ["/review", "Weekly review", "history"], ["/routines", "Routines", "repeat"], ["/okrs", "OKRs", "target"], ["/reports", "Reports", "chart-column"],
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
    document.documentElement.dataset.theme = dark ? "dark" : "light";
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
      <div className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-full focus:bg-surface focus:px-5 focus:py-3">Skip to content</a>
        <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-2 bg-surface px-3 shadow-[0_1px_0_var(--rj-line)] sm:px-4">
          <Link href="/" className="flex min-h-11 shrink-0 items-center gap-3 rounded-md pr-2 lg:w-56 lg:pl-2">
            <img src="/icons/icon-192.png" alt="" className="size-8 rounded-sm" />
            <span className="font-bold tracking-tight max-lg:sr-only">PM Workspace</span>
          </Link>
          <button type="button" onClick={() => setCommandOpen(true)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-full border border-field bg-surface px-4 text-left text-base text-soft hover:border-ink focus-visible:rounded-full lg:max-w-md">
            <Icon name="search" /><span className="truncate">Search or ask AI</span><kbd className="ml-auto hidden whitespace-nowrap font-sans text-sm text-faint xl:inline">Ctrl K</kbd>
          </button>
          <span className="hidden flex-1 lg:block" />
          <PhoneSyncChip />
          <ZoneChip />
          <IconButton icon="sparkles" label="Ask AI" className="max-sm:hidden" onClick={() => openAi({ action: "command" })} />
          <Bell />
          {/* on a phone the round button in the bottom bar adds; the header keeps its room for search */}
          <Button tone="primary" size="sm" className="max-lg:hidden" onClick={() => openQuickAdd()}><Icon name="plus" />Add</Button>
        </header>
        <div className="flex">
          <Sidebar open={navOpen} reviewCount={reviewCount} onClose={() => setNavOpen(false)} />
          {navOpen ? <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-backdrop lg:hidden" onClick={() => setNavOpen(false)} /> : null}
          <div className="flex min-w-0 flex-1 flex-col">
            <TimeZoneNotice />
            <AutoEnrich />
            {error ? <div role="alert" className="mx-4 mt-4 rounded-md bg-bad-soft px-4 py-3 text-base text-bad lg:mx-8"><Icon name="triangle-alert" /> Could not load your data: {error}</div> : null}
            <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-32 pt-6 lg:px-8 lg:pb-12 lg:pt-8">{children}</main>
          </div>
        </div>
      </div>
      <BottomBar reviewCount={reviewCount} onMenu={() => setNavOpen((v) => !v)} />
      <DragOverlay dropAnimation={null}>
        {dragging ? <div className="max-w-sm rounded-md bg-surface px-4 py-3 text-base font-semibold shadow-float">{dragging.title}</div> : null}
      </DragOverlay>
      <TaskDrawer />
      <FollowUp />
      <QuickAdd />
      <CommandBar />
      <AiPanel />
      <div aria-live="polite" className="no-print fixed bottom-28 left-1/2 z-[60] flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col items-center gap-2 lg:bottom-6">
        {toasts.map((t) => (
          <div key={t.id} className={cx("flex items-center gap-1 rounded-xl py-1 pl-5 pr-1 text-sm font-semibold shadow-float", t.tone === "error" ? "bg-bad text-bad-ink" : "bg-ink text-page")}>
            {t.tone === "error" ? <Icon name="triangle-alert" className="mr-2 size-5" /> : null}
            <span className="min-w-0 py-2">{t.text}</span>
            {t.undo ? <button type="button" className="min-h-11 rounded-full px-4 font-bold underline underline-offset-4" onClick={() => { t.undo!(); dismiss(t.id); }}>Undo</button> : null}
            <button type="button" aria-label="Dismiss" className="grid size-11 shrink-0 place-items-center rounded-full" onClick={() => dismiss(t.id)}><Icon name="x" /></button>
          </div>
        ))}
      </div>
    </DndContext>
  );
}

const navRow = (active: boolean, over?: boolean) => cx(
  "flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-base font-medium transition-colors",
  active ? "bg-brand-soft font-semibold text-brand" : "text-soft hover:bg-surface-2 hover:text-ink", over && "ring-2 ring-brand",
);

function SpaceDrop({ s, active }: { s: Space; active: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `space:${s.id}`, data: { type: "space", spaceId: s.id } });
  return (
    <Link ref={setNodeRef} href={`/s/${s.id}`} aria-current={active ? "page" : undefined} className={navRow(active, isOver)}>
      <span className="grid w-5 shrink-0 place-items-center"><SpaceDot colour={s.colour} square={s.kind === "project"} className="size-3" /></span>
      <span className="min-w-0 break-words leading-snug">{s.name}</span>
      {s.kind === "project" ? <span className="ml-auto"><HealthDot h={s.health} /></span> : null}
    </Link>
  );
}

/** A number to look at: beside the word it belongs to. */
const Count = ({ n, className }: { n: number; className?: string }) => (
  <span className={cx("grid h-6 min-w-6 place-items-center rounded-full bg-brand px-2 text-sm font-bold leading-none text-brand-ink tabular-nums", className)}>{n}</span>
);

function NavItem({ href, label, icon, active }: { href: string; label: string; icon: IconName; active: boolean }) {
  return <Link href={href} aria-current={active ? "page" : undefined} className={navRow(active)}><Icon name={icon} />{label}</Link>;
}

function SpaceGroup({ title, domain, spaces, pathname }: { title: string; domain: Domain; spaces: Space[]; pathname: string }) {
  const router = useRouter();
  const projects = spaces.filter((s) => s.kind === "project");
  const areas = spaces.filter((s) => s.kind === "personal");
  return (
    <section aria-label={title} className="mt-6">
      <div className="flex items-center justify-between pl-3">
        <h2 className="text-sm font-semibold muted">{title}</h2>
        <Menu label={<Icon name="plus" />} ariaLabel={`New in ${title.toLowerCase()}`} align="right" items={[
          { label: "New project", onClick: () => router.push(`/portfolio?new=project&domain=${domain}`) },
          { label: "New area", onClick: () => router.push(`/portfolio?new=area&domain=${domain}`) },
        ]} />
      </div>
      <ul className="space-y-1">
        {[...projects, ...areas].map((s) => <li key={s.id}><SpaceDrop s={s} active={pathname === `/s/${s.id}`} /></li>)}
        {!spaces.length ? <li className="px-3 py-2 text-sm muted">Nothing here yet.</li> : null}
      </ul>
    </section>
  );
}

function Sidebar({ open, reviewCount, onClose }: { open: boolean; reviewCount: number; onClose: () => void }) {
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
    <nav aria-label="Main" className={cx(
      "no-print fixed inset-y-0 left-0 z-40 w-[min(20rem,86vw)] shrink-0 overflow-y-auto overscroll-contain bg-surface p-4 transition-transform",
      "lg:sticky lg:top-16 lg:z-0 lg:h-[calc(100dvh-4rem)] lg:w-64 lg:translate-x-0 lg:bg-transparent lg:px-4 lg:py-6 lg:visible",
      open ? "translate-x-0" : "invisible -translate-x-full")}>
      <div className="mb-2 flex items-center justify-between pl-3 lg:hidden">
        <span className="text-xl font-bold tracking-tight">Menu</span>
        <IconButton icon="x" label="Close menu" onClick={onClose} />
      </div>
      <ul className="space-y-1">
        {PRIMARY.map(([href, label, icon]) => (
          <li key={href}>
            {href === "/inbox"
              ? <InboxLink active={isActive(pathname, href)} count={reviewCount} />
              : <NavItem href={href} label={label} icon={icon} active={isActive(pathname, href)} />}
          </li>
        ))}
      </ul>
      {data.savedViews.filter((v) => v.pinned).length ? (
        <ul className="mt-1 space-y-1 pl-8">
          {data.savedViews.filter((v) => v.pinned).sort((a, b) => a.position - b.position).map((v) => (
            <li key={v.id}><Link href={`/tasks?view=${v.id}`} className="flex min-h-11 items-center rounded-md px-3 text-sm text-soft hover:bg-surface-2">{v.name}</Link></li>
          ))}
        </ul>
      ) : null}

      <SpaceGroup title="Work" domain="work" spaces={work} pathname={pathname} />
      <SpaceGroup title="Personal" domain="personal" spaces={personal} pathname={pathname} />

      <div className="mt-6">
        <button type="button" aria-expanded={moreOpen} className={cx(navRow(false), "w-full text-left")}
          onClick={() => { const v = !more; setMore(v); localStorage.setItem("pm-nav-more", v ? "1" : "0"); }}>
          <Icon name={moreOpen ? "chevron-down" : "chevron-right"} />More tools
        </button>
        {moreOpen ? (
          <ul className="mt-1 space-y-1">
            {MORE.map(([href, label, icon]) => <li key={href}><NavItem href={href} label={label} icon={icon} active={isActive(pathname, href)} /></li>)}
          </ul>
        ) : null}
      </div>

      <div className="mt-6 space-y-1">
        <NavItem href="/discarded" label="Discarded" icon="archive" active={isActive(pathname, "/discarded") || isActive(pathname, "/trash")} />
        <NavItem href="/settings" label="Settings" icon="settings" active={isActive(pathname, "/settings")} />
        <button type="button" className={cx(navRow(false), "w-full text-left")} onClick={async () => { await supabase.auth.signOut({ scope: "local" }); router.replace("/login"); }}>
          <Icon name="log-out" />Sign out
        </button>
        <p className="break-words px-3 pt-2 text-sm muted">{session?.user.email}</p>
      </div>
    </nav>
  );
}

/** Phone: the four things you reach for, and Add in the middle. */
function BottomBar({ reviewCount, onMenu }: { reviewCount: number; onMenu: () => void }) {
  const pathname = usePathname();
  const { openQuickAdd } = useUi();
  const look = "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full py-2 text-sm font-semibold leading-none focus-visible:rounded-full";
  const item = (href: string, label: string, icon: IconName, badge?: number) => {
    const on = isActive(pathname, href);
    return (
      <Link href={href} aria-current={on ? "page" : undefined} className={cx(look, on ? "bg-brand-soft text-brand" : "text-soft")}>
        <Icon name={icon} className="size-6" />{label}
        {badge ? <Count n={badge} className="absolute left-1/2 top-0 ml-1" /> : null}
      </Link>
    );
  };
  return (
    <nav aria-label="Quick" className="no-print fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-lg items-stretch gap-1 rounded-[36px] bg-[var(--rj-glass)] p-1 shadow-float backdrop-blur-lg lg:hidden">
      {item("/", "Today", "house")}
      {item("/inbox", "Inbox", "inbox", reviewCount)}
      <button type="button" aria-label="Add" onClick={() => openQuickAdd()} className="grid size-14 shrink-0 place-items-center self-center rounded-full bg-brand text-brand-ink focus-visible:rounded-full"><Icon name="plus" className="size-7" /></button>
      {item("/tasks", "Tasks", "square-check")}
      <button type="button" onClick={onMenu} className={cx(look, "text-soft")}><Icon name="menu" className="size-6" />Menu</button>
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
      className={cx(btn("ghost", "sm"), "shrink-0 max-sm:min-w-11 max-sm:px-2", s.waiting && !s.paused ? "text-warn" : "text-soft")}>
      <Icon name={s.paused ? "pause" : "refresh-cw"} className={cx("size-5", busy && "animate-spin")} />
      <span className="hidden xl:inline">{label}</span>
      {s.waiting && !s.paused ? <span className="tabular-nums xl:hidden">{s.waiting}</span> : null}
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
      className="hidden min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-semibold text-soft hover:bg-surface-2 lg:inline-flex">
      <Icon name="clock" />{fmtClock(now, tz)} {zoneShort(tz)}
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
<div role="status" className="mx-4 mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-warn-soft px-4 py-3 text-base lg:mx-8">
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
    <Link ref={setNodeRef} href="/inbox" aria-current={active ? "page" : undefined} className={navRow(active, isOver)}>
      <Icon name="inbox" />Inbox
      {count ? <Count n={count} className="ml-auto" /> : null}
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
      <button type="button" aria-label={`Notifications, ${unread.length} unread`} aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="relative grid size-11 place-items-center rounded-full text-soft hover:bg-surface-2 hover:text-ink focus-visible:rounded-full">
        <Icon name="bell" />
        {unread.length ? <span className="absolute left-6 top-0 grid h-6 min-w-6 place-items-center rounded-full bg-bad px-1 text-sm font-bold leading-none text-bad-ink">{unread.length}</span> : null}
      </button>
      {open ? (
        <div className="fixed inset-x-3 top-[4.5rem] z-30 rounded-xl bg-surface p-3 shadow-float sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between gap-2 pl-3">
            <h2 className="text-lg font-bold tracking-tight">Notifications</h2>
            <Button size="sm" tone="ghost" onClick={async () => { await supabase.rpc("pm_notifications_read", { p_id: null }); await reload(); }}>Mark all read</Button>
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {data.notifications.filter((n) => new Date(n.fire_at) <= new Date()).slice(0, 40).map((n) => (
              <li key={n.id}>
                <button type="button" className={cx("block w-full rounded-md px-3 py-3 text-left text-base hover:bg-surface-2", !n.read_at && "font-semibold")} onClick={async () => {
                  await supabase.rpc("pm_notifications_read", { p_id: n.id });
                  if (n.entity_type === "task" && n.entity_id) openTask(n.entity_id);
                  else if (n.url) router.push(n.url);
                  setOpen(false);
                  void reload();
                }}>
                  <span className="block break-words">{n.title}</span>
                  <span className="block text-sm font-normal muted">{n.body ?? ""} · {fmtStamp(n.fire_at)}</span>
                </button>
              </li>
            ))}
            {!data.notifications.length ? <li className="px-3 py-6 text-center text-base muted">Nothing yet.</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
