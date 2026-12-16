"use client";

import { useEffect, useState, type ReactNode } from "react";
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
import type { Space, Task } from "@/lib/types";
import { useSession } from "../AuthGate";
import { AiPanel } from "../ai/AiPanel";
import { TaskDrawer } from "../task/TaskDrawer";
import { CommandBar } from "./CommandBar";
import { QuickAdd } from "./QuickAdd";
import { useUi } from "./ui-state";
import { Button, cx, HealthDot } from "../ui";

const NAV: [string, string, string][] = [
  ["/", "Today", "☀"], ["/inbox", "Inbox", "📥"], ["/plan", "Week plan", "🗓"], ["/portfolio", "Portfolio", "▦"], ["/tasks", "Tasks", "☑"],
  ["/commitments", "Commitments", "🤝"], ["/deliverables", "Deliverables", "📦"], ["/calendar", "Calendar", "📅"],
  ["/people", "People", "👥"], ["/notes", "Notes", "📝"], ["/review", "Weekly review", "🔁"], ["/routines", "Routines", "↻"], ["/okrs", "OKRs", "◎"], ["/reports", "Reports", "📊"],
];

/** The frame of every signed-in screen, and the one drag-and-drop context (FR-DND-1). */
export function AppShell({ children }: { children: ReactNode }) {
  const { data, toasts, dismiss, error } = useStore();
  const { setCommandOpen, openQuickAdd, openAi } = useUi();
  const [dragging, setDragging] = useState<Task | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const pathname = usePathname();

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
        <Sidebar open={navOpen} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b line bg-[var(--bg)]/90 px-3 py-2 backdrop-blur">
            <button type="button" className="rounded p-1.5 md:hidden" aria-label="Menu" onClick={() => setNavOpen((v) => !v)}>☰</button>
            <button type="button" onClick={() => setCommandOpen(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border line bg-[var(--panel)] px-3 py-1.5 text-left text-sm muted md:max-w-md">
              <span>🔍</span><span className="truncate">Search or ask AI…</span><kbd className="ml-auto hidden rounded border line px-1 text-[10px] sm:inline">Ctrl K</kbd>
            </button>
            <Button tone="primary" onClick={() => openQuickAdd()} aria-label="Quick add">＋ <span className="hidden sm:inline">Add</span></Button>
            <Button tone="ghost" onClick={() => openAi({ action: "command" })} aria-label="Ask AI">✨</Button>
            <Bell />
          </header>
          {error ? <div role="alert" className="bg-red-50 px-4 py-2 text-sm text-red-800">Could not load your data: {error}</div> : null}
          <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 md:px-6">{children}</main>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging ? <div className="panel max-w-sm truncate px-3 py-2 text-sm shadow-xl">{dragging.title}</div> : null}
      </DragOverlay>
      <TaskDrawer />
      <QuickAdd />
      <CommandBar />
      <AiPanel />
      <div aria-live="polite" className="no-print fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col gap-2">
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
      className={cx("flex items-center gap-2 rounded-lg px-2 py-1 text-sm", active ? "bg-brand-50 font-medium text-brand-700 dark:bg-white/10 dark:text-white" : "hover:bg-black/5 dark:hover:bg-white/5", isOver && "ring-2 ring-brand-500")}>
      {s ? <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.colour }} aria-hidden /> : null}
      <span className="truncate">{s?.name ?? "Inbox"}</span>
      {s && s.kind === "project" ? <span className="ml-auto"><HealthDot h={s.health} /></span> : null}
    </Link>
  );
}

function Sidebar({ open }: { open: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data } = useStore();
  const { moveToSpace } = useTaskActions();
  const session = useSession();
  const spaces = data.spaces.filter((s) => !s.archived_at).sort(compareRank);
  const projects = spaces.filter((s) => s.kind === "project");
  const areas = spaces.filter((s) => s.kind === "personal");
  const inboxCount = data.tasks.filter((t) => !t.space_id && !t.deleted_at && t.category === "todo").length + data.inbox.filter((i) => !i.triaged_at).length;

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
    <nav aria-label="Main" className={cx("no-print fixed inset-y-0 left-0 z-30 w-64 shrink-0 overflow-y-auto border-r line bg-[var(--panel)] px-3 py-3 transition-transform md:sticky md:top-0 md:h-screen md:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
      <div className="mb-3 flex items-center gap-2 px-2">
        <img src="/icons/icon-192.png" alt="" className="h-6 w-6 rounded" />
        <span className="font-semibold">PM Workspace</span>
      </div>
      <ul className="space-y-0.5">
        {NAV.map(([href, label, icon]) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <li key={href}>
              {href === "/inbox" ? (
                <InboxLink active={active} count={inboxCount} />
              ) : (
                <Link href={href} className={cx("flex items-center gap-2 rounded-lg px-2 py-1 text-sm", active ? "bg-brand-50 font-medium text-brand-700 dark:bg-white/10 dark:text-white" : "hover:bg-black/5 dark:hover:bg-white/5")}>
                  <span aria-hidden className="w-4 text-center">{icon}</span>{label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {data.savedViews.filter((v) => v.pinned).length ? (
        <>
          <h2 className="mb-1 mt-4 px-2 text-[11px] font-semibold uppercase muted">Saved views</h2>
          <ul className="space-y-0.5">
            {data.savedViews.filter((v) => v.pinned).sort((a, b) => a.position - b.position).map((v) => (
              <li key={v.id}><Link href={`/tasks?view=${v.id}`} className="block truncate rounded-lg px-2 py-1 text-sm hover:bg-black/5">{v.name}</Link></li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="mb-1 mt-4 flex items-center justify-between px-2">
        <h2 className="text-[11px] font-semibold uppercase muted">Projects</h2>
        <Link href="/portfolio?new=1" className="text-xs text-brand-600" aria-label="New project">＋</Link>
      </div>
      <ul className="space-y-0.5">{projects.map((s) => <li key={s.id}><SpaceDrop s={s} active={pathname === `/s/${s.id}`} /></li>)}</ul>
      <h2 className="mb-1 mt-4 px-2 text-[11px] font-semibold uppercase muted">Areas</h2>
      <ul className="space-y-0.5">{areas.map((s) => <li key={s.id}><SpaceDrop s={s} active={pathname === `/s/${s.id}`} /></li>)}</ul>
      <div className="mt-6 border-t line pt-3 text-sm">
        <Link href="/settings" className={cx("block rounded-lg px-2 py-1", pathname.startsWith("/settings") ? "bg-brand-50 font-medium" : "hover:bg-black/5")}>⚙ Settings</Link>
        <Link href="/trash" className="block rounded-lg px-2 py-1 hover:bg-black/5">🗑 Trash</Link>
        <button type="button" className="block w-full rounded-lg px-2 py-1 text-left hover:bg-black/5" onClick={async () => { await supabase.auth.signOut(); router.replace("/login"); }}>
          Sign out
        </button>
        <p className="mt-2 truncate px-2 text-[11px] muted">{session?.user.email}</p>
      </div>
    </nav>
  );
}

function InboxLink({ active, count }: { active: boolean; count: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: "space:inbox", data: { type: "space", spaceId: null } });
  return (
    <Link ref={setNodeRef} href="/inbox" className={cx("flex items-center gap-2 rounded-lg px-2 py-1 text-sm", active ? "bg-brand-50 font-medium text-brand-700 dark:bg-white/10 dark:text-white" : "hover:bg-black/5 dark:hover:bg-white/5", isOver && "ring-2 ring-brand-500")}>
      <span aria-hidden className="w-4 text-center">📥</span>Inbox
      {count ? <span className="ml-auto rounded-full bg-brand-600 px-1.5 text-[10px] text-white">{count}</span> : null}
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
                  <span className="block text-xs font-normal muted">{n.body ?? ""} · {new Date(n.fire_at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</span>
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
