"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDndMonitor } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useStore } from "@/lib/data/store";
import { isOpenTask, isTaskOverdue, tzOf } from "@/lib/data/select";
import { suggestHealth } from "@/lib/health";
import { METHODOLOGY_LABEL } from "@/lib/methodology";
import { NewProject } from "@/components/NewSpace";
import { compareRank, rankBetween } from "@/lib/rank";
import { formatDate, toZoned } from "@/lib/dates";
import type { Domain, Health, Space } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { Button, Check, cx, Empty, HEALTH_WORD, HealthDot, Icon, PageHeader, Select } from "@/components/ui";

const STATUS_LABEL: Record<Space["status"], string> = { idea: "Idea", planned: "Planned", active: "Active", on_hold: "On hold", done: "Done", cancelled: "Cancelled" };

/** Portfolio (FR-PRJ-1..6): every project on one page, ranked by drag. */
export default function PortfolioPage() {
  return <Suspense><Portfolio /></Suspense>;
}

function Portfolio() {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const params = useSearchParams();
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  const [creating, setCreating] = useState<null | { kind: "project" | "personal"; domain: Domain }>(null);
  useEffect(() => {
    const n = params.get("new");
    if (n) setCreating({ kind: n === "area" ? "personal" : "project", domain: params.get("domain") === "personal" ? "personal" : "work" });
  }, [params]);

  const projects = data.spaces.filter((s) => s.kind === "project" && (showAll || (!s.archived_at && !["done", "cancelled"].includes(s.status)))).sort(compareRank);

  useDndMonitor({
    onDragEnd(e) {
      if (e.active.data.current?.type !== "project" || e.over?.data.current?.type !== "project") return;
      const from = projects.findIndex((p) => `proj:${p.id}` === e.active.id);
      const to = projects.findIndex((p) => `proj:${p.id}` === e.over!.id);
      if (from < 0 || to < 0 || from === to) return;
      const rest = projects.filter((_, i) => i !== from);
      const rank = rankBetween(rest[to - 1]?.rank ?? null, rest[to]?.rank ?? null);
      void apply([{ op: "update", entity: "space", id: projects[from].id, fields: { rank } }], { label: "Reordered" });
    },
  });

  return (
    <div>
      <PageHeader title="Portfolio" sub="The order is your ranking. The top three active projects count most in Today's suggestions."
        actions={<>
          <Check label="Show done and archived" checked={showAll} onChange={setShowAll} />
          <Button onClick={() => openAi({ action: "portfolio_attention" })}><Icon name="sparkles" /> What needs attention?</Button>
          <Button tone="primary" onClick={() => setCreating({ kind: "project", domain: "work" })}>New project</Button>
        </>} />
      {projects.length ? (
        <>
        {/* a phone gets one card per project; the full table needs a wider screen */}
        <ul className="space-y-2 lg:hidden">{projects.map((p, i) => <ProjectCard key={p.id} s={p} index={i} />)}</ul>
        <div className="panel overflow-x-auto max-lg:hidden">
          <table className="sheet-table min-w-[760px] text-base">
            <thead>
              <tr className="border-b line text-left text-sm muted">
                <th className="w-6" /><th className="py-2">Project</th><th>Status</th><th>Health</th><th>Suggested</th><th>Open</th><th>Overdue</th><th>Next deliverable</th><th>Target</th>
              </tr>
            </thead>
            <SortableContext items={projects.map((p) => `proj:${p.id}`)} strategy={verticalListSortingStrategy}>
              <tbody>{projects.map((p, i) => <ProjectRow key={p.id} s={p} index={i} />)}</tbody>
            </SortableContext>
          </table>
        </div>
        </>
      ) : <Empty>No projects yet. Make one to get a board, backlog, deliverables and more.</Empty>}
      {creating ? <NewProject kind={creating.kind} domain={creating.domain} onClose={() => { setCreating(null); if (params.get("new")) router.replace("/portfolio"); }} /> : null}
    </div>
  );
}

function ProjectRow({ s, index }: { s: Space; index: number }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `proj:${s.id}`, data: { type: "project" } });
  const tasks = data.tasks.filter((t) => t.space_id === s.id && isOpenTask(t));
  const overdue = tasks.filter((t) => isTaskOverdue(t, tz)).length;
  const dels = data.deliverables.filter((d) => d.space_id === s.id);
  const next = dels.filter((d) => d.due_at && !["delivered", "accepted", "dropped"].includes(d.status)).sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1))[0];
  const sug = useMemo(() => suggestHealth({ deliverables: dels, risks: data.raid.filter((r) => r.space_id === s.id), commitments: data.commitments.filter((c) => c.space_id === s.id) }, tz),
    [dels, data.raid, data.commitments, s.id, tz]);
  return (
    <tr ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cx("border-b line", isDragging && "opacity-40")}>
      <td className="pl-2"><button type="button" aria-label={`Drag to rank ${s.name}`} className="grid size-11 cursor-grab touch-none place-items-center rounded-full text-faint hover:text-ink" {...attributes} {...listeners}><Icon name="grip-vertical" /></button></td>
      <td className="py-2">
        <Link href={`/s/${s.id}`} className="font-semibold hover:underline inline-flex min-h-11 items-center underline-offset-4">{index + 1}. {s.name}</Link>
        <div className="text-sm muted">{METHODOLOGY_LABEL[s.methodology]}{s.goal ? ` · ${s.goal}` : ""}</div>
      </td>
      <td>
        <Select aria-label="Status" value={s.status} onChange={(e) => apply([{ op: "update", entity: "space", id: s.id, fields: { status: e.target.value } }])}>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </td>
      <td>
        <div className="flex items-center gap-1">
          <HealthDot h={s.health} />
          <Select aria-label="Health" value={s.health} onChange={(e) => apply([{ op: "update", entity: "space", id: s.id, fields: { health: e.target.value } }])}>
            {(["green", "amber", "red"] as Health[]).map((h) => <option key={h} value={h}>{HEALTH_WORD[h]}</option>)}
          </Select>
        </div>
      </td>
      <td title={sug.reasons.join("\n") || "Nothing flagged"}>
        <span className="inline-flex items-center gap-1 text-sm"><HealthDot h={sug.health} />{sug.health !== s.health ? <span className="text-warn">differs</span> : <span className="muted">same</span>}</span>
        {sug.reasons[0] ? <div className="max-w-48 break-words text-sm muted">{sug.reasons[0]}</div> : null}
      </td>
      <td>{tasks.length}</td>
      <td className={overdue ? "font-semibold text-bad" : ""}>{overdue}</td>
      <td className="max-w-48 break-words text-sm">{next ? `${next.name} · ${formatDate(toZoned(next.due_at!, tz).date)}` : "—"}</td>
      <td className="text-sm">{s.target_date ? formatDate(s.target_date) : "—"}</td>
    </tr>
  );
}


/** The phone view of one project: name, status and health to change, and what is open. */
function ProjectCard({ s, index }: { s: Space; index: number }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const tasks = data.tasks.filter((t) => t.space_id === s.id && isOpenTask(t));
  const overdue = tasks.filter((t) => isTaskOverdue(t, tz)).length;
  const next = data.deliverables.filter((d) => d.space_id === s.id && d.due_at && !["delivered", "accepted", "dropped"].includes(d.status)).sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1))[0];
  return (
    <li className="panel p-5">
      <div className="flex items-start justify-between gap-2">
        <Link href={`/s/${s.id}`} className="min-w-0 font-semibold hover:underline inline-flex min-h-11 items-center underline-offset-4">{index + 1}. {s.name}</Link>
        <HealthDot h={s.health} />
      </div>
      <p className="mt-1 text-sm muted">
        {tasks.length} open{overdue ? <span className="font-semibold text-bad"> · {overdue} overdue</span> : null}
        {next ? ` · Next: ${next.name}, ${formatDate(toZoned(next.due_at!, tz).date)}` : ""}
        {s.target_date ? ` · Target ${formatDate(s.target_date)}` : ""}
      </p>
      <div className="mt-2 flex gap-2">
        <Select aria-label={`Status of ${s.name}`} value={s.status} onChange={(e) => apply([{ op: "update", entity: "space", id: s.id, fields: { status: e.target.value } }])}>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label={`Health of ${s.name}`} value={s.health} onChange={(e) => apply([{ op: "update", entity: "space", id: s.id, fields: { health: e.target.value } }])}>
          {(["green", "amber", "red"] as Health[]).map((h) => <option key={h} value={h}>{HEALTH_WORD[h]}</option>)}
        </Select>
      </div>
    </li>
  );
}
