"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { domainOf } from "@/lib/data/select";
import { compareRank } from "@/lib/rank";
import { useSession } from "@/components/AuthGate";
import { useUi } from "@/components/shell/ui-state";
import { HealthDot, Icon, PageHeader, SpaceDot, type IconName } from "@/components/ui";

const TOOLS: [string, string, IconName][] = [
  ["/calendar", "Calendar", "calendar"], ["/plan", "Week plan", "calendar-days"], ["/portfolio", "Portfolio", "layout-grid"],
  ["/commitments", "Commitments", "flag"], ["/deliverables", "Deliverables", "package"], ["/notes", "Notes", "file-text"],
  ["/review", "Weekly review", "history"], ["/routines", "Routines", "repeat"], ["/okrs", "OKRs", "target"],
  ["/reports", "Reports", "chart-column"], ["/inbox?tab=home", "File loose tasks", "inbox"],
];

const ROW = "flex min-h-14 w-full items-center gap-4 rounded-md px-3 py-2 text-left text-base hover:bg-surface-2";

/** More: everything that is not a task to pick up, in the same order as on the phone. */
export default function MorePage() {
  const { data } = useStore();
  const { openAi } = useUi();
  const router = useRouter();
  const session = useSession();
  const spaces = data.spaces.filter((s) => !s.archived_at).sort(compareRank);
  const views = data.savedViews.filter((v) => v.pinned).sort((a, b) => a.position - b.position);

  const row = (icon: IconName, title: string, line?: string) => (
    <>
      <Icon name={icon} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {line ? <span className="block text-sm muted">{line}</span> : null}
      </span>
      <Icon name="chevron-right" className="size-5 text-faint" />
    </>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="More" />
      <div className="panel p-2">
        <Link href="/people" className={ROW}>{row("users", "People", "What you owe each other")}</Link>
        <button type="button" className={ROW} onClick={() => openAi({ action: "command" })}>{row("sparkles", "Ask AI", "Questions, plan my day")}</button>
        <Link href="/tasks" className={ROW}>{row("search", "Search all tasks", "Filters and saved views")}</Link>
        <Link href="/discarded" className={ROW}>{row("archive", "Skipped and dropped", "Check if anything was missed")}</Link>
        <Link href="/settings" className={ROW}>{row("settings", "Settings")}</Link>
      </div>

      <section aria-label="Projects and areas">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Projects and areas</h2>
          <Link href="/portfolio?new=project" className="inline-flex min-h-11 items-center gap-2 font-semibold text-brand"><Icon name="plus" />New</Link>
        </div>
        <div className="panel p-2">
          {spaces.map((s) => (
            <Link key={s.id} href={`/s/${s.id}`} className={ROW}>
              <SpaceDot colour={s.colour} square={s.kind === "project"} className="size-3" />
              <span className="min-w-0 flex-1 break-words font-semibold">{s.name}<span className="ml-2 text-sm font-normal muted">{domainOf(s) === "personal" ? "Personal" : "Work"}</span></span>
              {s.kind === "project" ? <HealthDot h={s.health} /> : null}
            </Link>
          ))}
          {!spaces.length ? <p className="px-3 py-3 text-base muted">None yet.</p> : null}
        </div>
      </section>

      <section aria-label="Work tools">
        <h2 className="mb-2 text-lg font-semibold">Work tools</h2>
        <div className="panel grid p-2 sm:grid-cols-2">
          {TOOLS.map(([href, label, icon]) => <Link key={href} href={href} className={ROW}>{row(icon, label)}</Link>)}
          {views.map((v) => <Link key={v.id} href={`/tasks?view=${v.id}`} className={ROW}>{row("pin", v.name, "Saved view")}</Link>)}
        </div>
      </section>

      <div className="panel p-2">
        <button type="button" className={ROW} onClick={async () => { await supabase.auth.signOut({ scope: "local" }); router.replace("/login"); }}>
          <Icon name="log-out" /><span className="font-semibold">Sign out</span>
        </button>
        <p className="break-words px-3 pb-2 text-sm muted">{session?.user.email}</p>
      </div>
    </div>
  );
}
