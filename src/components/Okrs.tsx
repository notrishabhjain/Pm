"use client";

import { useMemo, useState } from "react";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { formatDate, todayIn } from "@/lib/dates";
import { compareRank, rankBetween } from "@/lib/rank";
import { krProgress, objectiveProgress, pace, PACE_LABEL, quarterOf, type Pace } from "@/lib/okr";
import type { KeyResult, Objective, Task } from "@/lib/types";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { Badge, Button, Card, cx, Empty, Field, Input, Modal, Select, Textarea } from "@/components/ui";

const PACE_TONE: Record<Pace, string> = {
  ahead: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
  on_track: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
  behind: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  at_risk: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
  not_started: "", closed: "",
};

const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * FR-MTH-11: OKRs. Objectives with key results; a key result shows progress
 * from its linked tasks (drag tasks onto it) or from a number you update.
 * With spaceId it shows that project's objectives; without, every objective.
 */
export function Okrs({ spaceId }: { spaceId?: string }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [showClosed, setShowClosed] = useState(false);
  const [edit, setEdit] = useState<Objective | "new" | null>(null);
  const objectives = useMemo(() => data.objectives
    .filter((o) => (spaceId ? o.space_id === spaceId : true) && (showClosed || o.status !== "closed"))
    .sort((a, b) => b.period_start.localeCompare(a.period_start) || compareRank(a, b)), [data.objectives, spaceId, showClosed]);

  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const over = String(e.over?.id ?? "");
      if (!t || !over.startsWith("kr:")) return;
      const kr = data.keyResults.find((k) => k.id === over.slice(3));
      if (!kr || t.key_result_id === kr.id) return;
      void apply([{ op: "update", entity: "task", id: t.id, fields: { key_result_id: kr.id } }], { label: `${t.title} → ${kr.title}` });
    },
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button tone="primary" onClick={() => setEdit("new")}>New objective</Button>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed</label>
        <span className="text-xs muted">Drag a task onto a key result to count it. Pace compares progress with how much of the period has gone.</span>
      </div>
      <div className="grid gap-3 xl:grid-cols-[1fr_20rem]">
        <div className="space-y-3">
          {objectives.length ? objectives.map((o) => <ObjectiveCard key={o.id} o={o} today={today} onEdit={() => setEdit(o)} spaceId={spaceId} />)
            : <Empty>No objectives yet. Add one for this quarter with two to four key results.</Empty>}
        </div>
        {objectives.length ? <LinkableTasks spaceId={spaceId} /> : null}
      </div>
      {edit ? <ObjectiveEditor o={edit === "new" ? null : edit} spaceId={spaceId} today={today} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function ObjectiveCard({ o, today, onEdit, spaceId }: { o: Objective; today: string; onEdit: () => void; spaceId?: string }) {
  const { data, apply } = useStore();
  const krs = data.keyResults.filter((k) => k.objective_id === o.id).sort(compareRank);
  const progress = objectiveProgress(o, data.keyResults, data.tasks);
  const p = pace(progress, o, today);
  const [kr, setKr] = useState("");
  const [measure, setMeasure] = useState<"tasks" | "number">("tasks");
  const space = o.space_id ? data.spaces.find((s) => s.id === o.space_id) : null;
  return (
    <Card title={
      <span className="flex flex-wrap items-center gap-2">
        <button className="hover:underline" onClick={onEdit}>{o.title}</button>
        <Badge className={PACE_TONE[p]}>{o.status === "closed" && o.score !== null ? `Scored ${pct(o.score)}` : PACE_LABEL[p]}</Badge>
        {o.status === "draft" ? <Badge>Draft</Badge> : null}
      </span>
    } actions={<span className="text-xs muted">{formatDate(o.period_start)} to {formatDate(o.period_end)}{!spaceId && space ? ` · ${space.name}` : ""}</span>}>
      <Bar value={progress} />
      {o.why ? <p className="mt-1 text-xs muted">{o.why}</p> : null}
      <ul className="mt-2 space-y-2">
        {krs.map((k) => <KrRow key={k.id} kr={k} closed={o.status === "closed"} />)}
      </ul>
      {o.status !== "closed" ? (
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (!kr.trim()) return;
          await apply([{ op: "create", entity: "key_result", fields: {
            objective_id: o.id, title: kr.trim(), measure, rank: rankBetween(krs.at(-1)?.rank ?? null, null),
            ...(measure === "number" ? { start_value: 0, target_value: 100, current_value: 0 } : {}),
          } }], { label: "Key result added" });
          setKr("");
        }}>
          <Input className="min-w-60 flex-1" aria-label="New key result" placeholder="Add a key result" value={kr} onChange={(e) => setKr(e.target.value)} />
          <Select aria-label="Measured by" value={measure} onChange={(e) => setMeasure(e.target.value as "tasks" | "number")}>
            <option value="tasks">Measured by tasks</option>
            <option value="number">Measured by a number</option>
          </Select>
          <Button type="submit" size="sm">Add</Button>
        </form>
      ) : null}
    </Card>
  );
}

function KrRow({ kr, closed }: { kr: KeyResult; closed: boolean }) {
  const { data, apply } = useStore();
  const { setNodeRef, isOver } = useDroppable({ id: `kr:${kr.id}`, data: { type: "kr" }, disabled: closed || kr.measure !== "tasks" });
  const [open, setOpen] = useState(false);
  const progress = krProgress(kr, data.tasks);
  const linked = data.tasks.filter((t) => t.key_result_id === kr.id && !t.deleted_at);
  const set = (fields: Record<string, unknown>) => void apply([{ op: "update", entity: "key_result", id: kr.id, fields }], { quiet: true });
  const num = (v: string) => (v === "" ? null : Number(v));
  return (
    <li ref={setNodeRef} className={cx("rounded-lg border line p-2", isOver && "ring-2 ring-brand-500")}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{kr.title}</span>
        <span className="ml-auto text-xs tabular-nums">{pct(progress)}</span>
      </div>
      <Bar value={progress} thin />
      {kr.measure === "tasks" ? (
        <div className="mt-1 text-xs muted">
          <button className="hover:underline" onClick={() => setOpen(!open)}>
            {linked.filter((t) => t.category === "done").length} of {linked.filter((t) => t.category !== "dropped").length} tasks done
          </button>
          {!closed ? " · drag tasks here" : ""}
          {open ? <div className="mt-1">{linked.map((t) => <DraggableTaskRow key={t.id} t={t} compact />)}</div> : null}
        </div>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">From <Input className="w-20" type="number" defaultValue={kr.start_value} disabled={closed} onBlur={(e) => set({ start_value: num(e.target.value) ?? 0 })} /></label>
          <label className="flex items-center gap-1">Now <Input className="w-20" type="number" defaultValue={kr.current_value ?? ""} disabled={closed} onBlur={(e) => set({ current_value: num(e.target.value) })} /></label>
          <label className="flex items-center gap-1">Target <Input className="w-20" type="number" defaultValue={kr.target_value ?? ""} disabled={closed} onBlur={(e) => set({ target_value: num(e.target.value) })} /></label>
          <label className="flex items-center gap-1">Unit <Input className="w-16" defaultValue={kr.unit ?? ""} disabled={closed} onBlur={(e) => set({ unit: e.target.value || null })} /></label>
        </div>
      )}
      {!closed ? (
        <button className="mt-1 text-xs muted hover:underline" onClick={() => void apply([{ op: "delete", entity: "key_result", id: kr.id }], { label: "Key result deleted" })}>Delete</button>
      ) : null}
    </li>
  );
}

/** Open tasks not yet counted by a key result, to drag onto one. */
function LinkableTasks({ spaceId }: { spaceId?: string }) {
  const { data } = useStore();
  const [q, setQ] = useState("");
  const list = data.tasks.filter((t) => isOpenTask(t) && !t.key_result_id && (!spaceId || t.space_id === spaceId)
    && (!q || t.title.toLowerCase().includes(q.toLowerCase()))).slice(0, 40);
  return (
    <aside className="panel h-fit p-3" aria-label="Tasks to link">
      <h3 className="text-sm font-semibold">Tasks to link</h3>
      <Input className="my-2" aria-label="Find a task" placeholder="Find a task" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.length ? list.map((t) => <DraggableTaskRow key={t.id} t={t} showSpace={!spaceId} compact />) : <Empty>No open tasks to link.</Empty>}
    </aside>
  );
}

function Bar({ value, thin }: { value: number; thin?: boolean }) {
  return (
    <div className={cx("mt-1 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10", thin ? "h-1.5" : "h-2.5")}
      role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-brand-500" style={{ width: pct(value) }} />
    </div>
  );
}

function ObjectiveEditor({ o, spaceId, today, onClose }: { o: Objective | null; spaceId?: string; today: string; onClose: () => void }) {
  const { data, apply } = useStore();
  const q = quarterOf(today);
  const [f, setF] = useState({
    title: o?.title ?? "", why: o?.why ?? "", period_start: o?.period_start ?? q.start, period_end: o?.period_end ?? q.end,
    status: o?.status ?? "active", space_id: o?.space_id ?? spaceId ?? "",
  });
  const progress = o ? objectiveProgress(o, data.keyResults, data.tasks) : 0;
  const [score, setScore] = useState(o?.score ?? progress);
  const save = async () => {
    if (!f.title.trim() || f.period_end < f.period_start) return;
    const fields = { ...f, title: f.title.trim(), why: f.why || null, space_id: f.space_id || null, score: f.status === "closed" ? score : null };
    const ok = o
      ? await apply([{ op: "update", entity: "objective", id: o.id, fields }], { label: f.status === "closed" && o.status !== "closed" ? "Objective closed and scored" : "Objective saved" })
      : await apply([{ op: "create", entity: "objective", fields }], { label: "Objective added" });
    if (ok) onClose();
  };
  const openTasks = data.tasks.filter((t) => isOpenTask(t) && (!f.space_id || t.space_id === f.space_id)).length;
  return (
    <Modal open onClose={onClose} title={o ? "Objective" : "New objective"} footer={
      <>
        {o ? <Button tone="danger" className="mr-auto" onClick={async () => { await apply([{ op: "delete", entity: "objective", id: o.id }], { label: "Objective deleted" }); onClose(); }}>Delete</Button> : null}
        <Button onClick={onClose}>Cancel</Button>
        <Button tone="primary" onClick={save} disabled={!f.title.trim() || f.period_end < f.period_start}>Save</Button>
      </>
    }>
      <Field label="Objective" hint="Qualitative and ambitious: what you want to be true"><Input autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <Field label="Why it matters"><Textarea rows={2} value={f.why} onChange={(e) => setF({ ...f, why: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From"><Input type="date" value={f.period_start} onChange={(e) => setF({ ...f, period_start: e.target.value })} /></Field>
        <Field label="To"><Input type="date" value={f.period_end} onChange={(e) => setF({ ...f, period_end: e.target.value })} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Project" hint={`${openTasks} open tasks to link from`}>
          <Select value={f.space_id} onChange={(e) => setF({ ...f, space_id: e.target.value })}>
            <option value="">Across everything</option>
            {data.spaces.filter((s) => !s.archived_at).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="State">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Objective["status"] })}>
            <option value="draft">Draft</option><option value="active">Active</option><option value="closed">Closed</option>
          </Select>
        </Field>
      </div>
      {f.status === "closed" ? (
        <Field label={`Final score: ${pct(score)}`} hint={`Measured progress is ${pct(progress)}. 60-70% is a good result for a stretch objective.`}>
          <input type="range" min={0} max={1} step={0.05} value={score} onChange={(e) => setScore(Number(e.target.value))} className="w-full" />
        </Field>
      ) : null}
    </Modal>
  );
}
