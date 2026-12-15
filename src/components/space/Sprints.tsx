"use client";

import { useEffect, useMemo, useState } from "react";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart } from "recharts";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { compareRank, rankBetween } from "@/lib/rank";
import { addDays, formatDate, todayIn } from "@/lib/dates";
import { burndown, defaultCapacity, velocity } from "@/lib/metrics";
import { vocabulary } from "@/lib/methodology";
import type { Space, Sprint, SprintSnapshot, Task } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { SortableTaskRow } from "../task/TaskRow";
import { Badge, Button, Card, cx, Empty, Field, Input, Modal, Select, Tabs, Textarea } from "../ui";
import { Burnup, Planning, Retro, Review, RowsModal, Standup } from "./Ceremonies";

const pts = (ts: Task[]) => ts.reduce((s, t) => s + (t.story_points ?? 0), 0);

/** Backlog (FR-MTH-4): one ranked list; drag to rank, or onto a sprint to plan it. */
export function Backlog({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const { openAi, openQuickAdd } = useUi();
  const voc = vocabulary(space.methodology);
  const backlog = data.tasks.filter((t) => t.space_id === space.id && isOpenTask(t) && !t.sprint_id && t.item_type !== "epic" && !(t.parent_task_id && t.item_type === "subtask")).sort(compareRank);
  const epics = data.tasks.filter((t) => t.space_id === space.id && t.item_type === "epic" && !t.deleted_at).sort(compareRank);
  const sprints = data.sprints.filter((s) => s.space_id === space.id && s.status !== "closed").sort((a, b) => (a.start_on ?? "").localeCompare(b.start_on ?? ""));
  const container = `backlog:${space.id}`;

  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const od = e.over?.data.current as { container?: string; task?: Task; type?: string; sprintId?: string } | undefined;
      if (!t || !od || t.space_id !== space.id) return;
      if (od.type === "sprint") {
        void apply([{ op: "update", entity: "task", id: t.id, fields: { sprint_id: od.sprintId } }], { label: `Planned into ${data.sprints.find((s) => s.id === od.sprintId)?.name}` });
        return;
      }
      if (od.container !== container || !od.task || od.task.id === t.id) return;
      const from = backlog.findIndex((x) => x.id === t.id);
      const to = backlog.findIndex((x) => x.id === od.task!.id);
      const rest = backlog.filter((x) => x.id !== t.id);
      const idx = rest.findIndex((x) => x.id === od.task!.id) + (from >= 0 && from < to ? 1 : 0);
      const rank = rankBetween(rest[idx - 1]?.rank ?? null, rest[idx]?.rank ?? null);
      void apply([{ op: "update", entity: "task", id: t.id, fields: { rank, ...(t.sprint_id ? { sprint_id: null } : {}) } }], { quiet: true });
    },
  });

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2" title={`Backlog · ${backlog.length} ${voc.items} · ${pts(backlog)} pts`} actions={<>
        <Button size="sm" onClick={() => openAi({ action: "backlog_refine", spaceId: space.id })}>✨ Refine</Button>
        <Button size="sm" tone="primary" onClick={() => openQuickAdd({ space_id: space.id, item_type: space.methodology === "scrum" || space.methodology === "scrumban" ? "story" : "task" })}>＋ Add</Button>
      </>}>
        <SortableContext id={container} items={backlog.map((t) => `task:${t.id}`)} strategy={verticalListSortingStrategy}>
          {backlog.map((t) => <SortableTaskRow key={t.id} t={t} container={container} showSpace={false}
            extra={t.parent_task_id ? <span className="max-w-32 truncate text-[11px] muted">{epics.find((e) => e.id === t.parent_task_id)?.title}</span> : null} />)}
        </SortableContext>
        {!backlog.length ? <Empty>The backlog is empty.</Empty> : null}
      </Card>
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase muted">Drop onto a sprint to plan</h3>
        {sprints.map((s) => <SprintDrop key={s.id} s={s} />)}
        {!sprints.length ? <Empty>No open sprints. Make one in the Sprints tab.</Empty> : null}
        {epics.length ? (
          <Card title="Epics">
            <ul className="space-y-1 text-sm">
              {epics.map((e) => {
                const kids = data.tasks.filter((t) => t.parent_task_id === e.id && !t.deleted_at);
                const done = kids.filter((k) => k.category === "done").length;
                return (
                  <li key={e.id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{e.title}</span>
                    <span className="text-xs muted">{done}/{kids.length}</span>
                    <div className="h-1.5 w-16 rounded bg-black/10"><div className="h-1.5 rounded bg-brand-500" style={{ width: `${kids.length ? (100 * done) / kids.length : 0}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function SprintDrop({ s }: { s: Sprint }) {
  const { data } = useStore();
  const { setNodeRef, isOver } = useDroppable({ id: `sprint:${s.id}`, data: { type: "sprint", sprintId: s.id } });
  const items = data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at && t.category !== "dropped");
  const p = pts(items);
  const over = s.capacity_points != null && p > s.capacity_points;
  return (
    <div ref={setNodeRef} className={cx("panel p-3 text-sm", isOver && "ring-2 ring-brand-500")}>
      <div className="flex items-center justify-between">
        <span className="font-medium">{s.name}</span>
        <Badge className={s.status === "active" ? "bg-emerald-100 text-emerald-800" : ""}>{s.status}</Badge>
      </div>
      <div className={cx("mt-1 text-xs", over ? "text-red-600" : "muted")}>
        {items.length} items · {p}{s.capacity_points != null ? ` / ${s.capacity_points}` : ""} pts{over ? " — over capacity" : ""}
      </div>
      {s.start_on ? <div className="text-xs muted">{formatDate(s.start_on)} – {formatDate(s.end_on)}</div> : null}
    </div>
  );
}

/** Sprints (FR-MTH-5..7): plan, start, close with carry-over, burndown and velocity. */
export function Sprints({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const sprints = data.sprints.filter((s) => s.space_id === space.id);
  const activeSprint = sprints.find((s) => s.status === "active");
  const planned = sprints.filter((s) => s.status === "planned").sort((a, b) => (a.start_on ?? "").localeCompare(b.start_on ?? ""));
  const closed = sprints.filter((s) => s.status === "closed").sort((a, b) => (b.end_on ?? "").localeCompare(a.end_on ?? ""));
  const [making, setMaking] = useState(false);
  const [closing, setClosing] = useState<Sprint | null>(null);
  const [planning, setPlanning] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [velRows, setVelRows] = useState<Sprint | null>(null);
  const [part, setPart] = useState<"charts" | "standup" | "review" | "retro">("charts");
  const vel = velocity(sprints);

  const start = async (s: Sprint) => {
    if (activeSprint) return;
    const items = data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at && t.category !== "dropped");
    await apply([{ op: "update", entity: "sprint", id: s.id, fields: { status: "active", committed_points: pts(items), start_on: s.start_on ?? today } }], { label: `${s.name} started` });
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end gap-2">
        <Button tone="primary" onClick={() => setMaking(true)}>New sprint</Button>
      </div>
      {activeSprint ? <ActiveSprint s={activeSprint} onClose={() => setClosing(activeSprint)} /> : <Empty>No sprint is running.</Empty>}
      {activeSprint ? (
        <div>
          <Tabs label="Ceremonies" value={part} onChange={setPart} tabs={[
            { id: "charts", label: "Burnup" }, { id: "standup", label: "Stand-up" }, { id: "review", label: "Review" }, { id: "retro", label: "Retro" },
          ]} />
          {part === "charts" ? <Burnup s={activeSprint} /> : null}
          {part === "standup" ? <Standup space={space} s={activeSprint} /> : null}
          {part === "review" ? <Review s={activeSprint} /> : null}
          {part === "retro" ? <Retro s={activeSprint} /> : null}
        </div>
      ) : null}
      {planned.length ? (
        <Card title="Planned">
          <ul className="divide-y line">
            {planned.map((s) => {
              const items = data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <span className="font-medium">{s.name}</span>
                  <span className="muted">{formatDate(s.start_on)} – {formatDate(s.end_on)}</span>
                  <span className="muted">{items.length} items · {pts(items)}{s.capacity_points != null ? `/${s.capacity_points}` : ""} pts</span>
                  {s.goal ? <span className="min-w-0 flex-1 truncate muted">{s.goal}</span> : <span className="flex-1" />}
                  <Button size="sm" onClick={() => setPlanning(planning === s.id ? null : s.id)}>{planning === s.id ? "Hide plan" : "Plan"}</Button>
                  <Button size="sm" onClick={() => openAi({ action: "sprint_propose", focus: { entity: "sprint", id: s.id } })}>✨ Fill to capacity</Button>
                  <Button size="sm" tone="primary" disabled={!!activeSprint} title={activeSprint ? "Close the running sprint first" : undefined} onClick={() => start(s)}>Start</Button>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
      {planning && planned.some((p) => p.id === planning) ? <Planning s={planned.find((p) => p.id === planning)!} /> : null}
      {vel.length ? (
        <Card title="Velocity · committed against completed" actions={<span className="text-xs muted">Click a sprint to see its items</span>}>
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={vel} onClick={(e) => { const n = (e as { activeLabel?: string } | null)?.activeLabel; const sp = closed.find((x) => x.name === n); if (sp) setVelRows(sp); }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="name" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Legend />
                <Bar dataKey="committed" fill="#a5b4fc" name="Committed" />
                <Bar dataKey="completed" fill="#4f46e5" name="Completed" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      ) : null}
      {closed.length ? (
        <Card title="Closed">
          <ul className="divide-y line text-sm">
            {closed.map((s) => (
              <li key={s.id} className="py-2">
                <div className="flex flex-wrap gap-3">
                  <span className="font-medium">{s.name}</span>
                  <span className="muted">{formatDate(s.start_on)} – {formatDate(s.end_on)}</span>
                  <span>{s.completed_points ?? 0} of {s.committed_points ?? 0} pts</span>
                  <button type="button" className="text-xs text-brand-600" onClick={() => setOpened(opened === s.id ? null : s.id)}>{opened === s.id ? "Hide review and retro" : "Review and retro"}</button>
                  <button type="button" className="text-xs text-brand-600" onClick={() => openAi({ action: "retro_summary", focus: { entity: "sprint", id: s.id } })}>✨ Retro summary</button>
                </div>
                {opened === s.id ? <div className="mt-2 space-y-3"><Review s={s} /><Retro s={s} /></div> : null}
                {s.goal ? <p className="text-xs muted">Goal: {s.goal}</p> : null}
                {s.retro ? <p className="mt-1 whitespace-pre-wrap text-xs">{s.retro}</p> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {velRows ? <RowsModal title={`${velRows.name}: ${velRows.completed_points ?? 0} of ${velRows.committed_points ?? 0} pts`} tasks={data.tasks.filter((t) => t.sprint_id === velRows.id && !t.deleted_at)} onClose={() => setVelRows(null)} /> : null}
      {making ? <NewSprint space={space} onClose={() => setMaking(false)} /> : null}
      {closing ? <CloseSprint s={closing} onClose={() => setClosing(null)} /> : null}
    </div>
  );
}

function ActiveSprint({ s, onClose }: { s: Sprint; onClose: () => void }) {
  const { data } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [snaps, setSnaps] = useState<SprintSnapshot[]>([]);
  useEffect(() => {
    supabase.from("pm_sprint_snapshot").select("sprint_id, day, remaining_points, done_points").eq("sprint_id", s.id)
      .then(({ data: rows }) => setSnaps((rows ?? []) as SprintSnapshot[]));
  }, [s.id]);
  const items = data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at);
  const burn = useMemo(() => burndown(s, snaps, data.tasks, today), [s, snaps, data.tasks, today]);
  const done = items.filter((t) => t.category === "done");
  const daysLeft = s.end_on ? Math.max(0, Math.round((new Date(s.end_on).getTime() - new Date(today).getTime()) / 86400000)) : null;
  return (
    <Card title={<span>{s.name} <Badge className="ml-1 bg-emerald-100 text-emerald-800">active</Badge></span>} actions={<Button tone="primary" size="sm" onClick={onClose}>Close sprint…</Button>}>
      <div className="mb-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <div><div className="text-xs muted">Goal</div>{s.goal || "—"}</div>
        <div><div className="text-xs muted">Dates</div>{formatDate(s.start_on)} – {formatDate(s.end_on)}{daysLeft != null ? ` · ${daysLeft}d left` : ""}</div>
        <div><div className="text-xs muted">Points</div>{pts(done)} done of {s.committed_points ?? pts(items)}</div>
        <div><div className="text-xs muted">Items</div>{done.length}/{items.length} done</div>
      </div>
      {burn.length ? (
        <div className="h-56">
          <ResponsiveContainer>
            <LineChart data={burn}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="day" fontSize={11} tickFormatter={(d: string) => d.slice(5)} /><YAxis fontSize={11} /><Tooltip /><Legend />
              <Line type="monotone" dataKey="ideal" stroke="#94a3b8" strokeDasharray="5 5" dot={false} name="Ideal" />
              <Line type="monotone" dataKey="remaining" stroke="#4f46e5" strokeWidth={2} name="Remaining" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : <p className="text-sm muted">The burndown starts once the sprint has dates.</p>}
    </Card>
  );
}

function NewSprint({ space, onClose }: { space: Space; onClose: () => void }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const sprints = data.sprints.filter((s) => s.space_id === space.id);
  const lastEnd = sprints.map((s) => s.end_on ?? "").sort().at(-1);
  const startDefault = lastEnd && lastEnd >= todayIn(tz) ? addDays(lastEnd, 1) : todayIn(tz);
  const [name, setName] = useState(`Sprint ${sprints.length + 1}`);
  const [goal, setGoal] = useState("");
  const [start, setStart] = useState(startDefault);
  const [end, setEnd] = useState(addDays(startDefault, 13));
  const cap = defaultCapacity(sprints);
  const [capacity, setCapacity] = useState(cap != null ? String(cap) : "");
  const save = async () => {
    await apply([{ op: "create", entity: "sprint", fields: { space_id: space.id, name, goal: goal || null, start_on: start, end_on: end, capacity_points: capacity === "" ? null : Number(capacity), status: "planned" } }], { label: `${name} planned` });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="New sprint" footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={save} disabled={!name.trim() || end < start}>Create</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Goal" className="col-span-2"><Input value={goal} onChange={(e) => setGoal(e.target.value)} /></Field>
        <Field label="Starts"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Ends"><Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label="Capacity (points)" hint={cap != null ? `Average of the last three sprints: ${cap}` : "No closed sprints yet"}>
          <Input type="number" min={0} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function CloseSprint({ s, onClose }: { s: Sprint; onClose: () => void }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const items = data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at);
  const open = items.filter(isOpenTask);
  const next = data.sprints.filter((x) => x.space_id === s.space_id && x.status === "planned").sort((a, b) => (a.start_on ?? "").localeCompare(b.start_on ?? ""))[0];
  const [carry, setCarry] = useState<string>(next ? next.id : "");
  const [retro, setRetro] = useState(s.retro ?? "");
  const save = async () => {
    const completed = pts(items.filter((t) => t.category === "done"));
    await apply([
      ...open.map((t) => ({ op: "update" as const, entity: "task" as const, id: t.id, fields: { sprint_id: carry || null } })),
      { op: "update", entity: "sprint", id: s.id, fields: { status: "closed", completed_points: completed, closed_at: new Date().toISOString(), retro: retro || null } },
    ], { label: `${s.name} closed: ${completed} pts done` });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Close ${s.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={save}>Close sprint</Button></>}>
      <div className="space-y-3 text-sm">
        <p>{items.length - open.length} of {items.length} items done; {open.length} not finished.</p>
        {open.length ? (
          <Field label="Move unfinished items to">
            <Select className="w-full" value={carry} onChange={(e) => setCarry(e.target.value)}>
              <option value="">The backlog</option>
              {data.sprints.filter((x) => x.space_id === s.space_id && x.status === "planned").map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="Retrospective notes" hint={<button type="button" className="text-brand-600" onClick={() => openAi({ action: "retro_summary", focus: { entity: "sprint", id: s.id }, onText: (t) => setRetro(t) })}>✨ Draft with AI</button>}>
          <Textarea rows={6} value={retro} onChange={(e) => setRetro(e.target.value)} placeholder="What went well, what didn't, what to change" />
        </Field>
      </div>
    </Modal>
  );
}
