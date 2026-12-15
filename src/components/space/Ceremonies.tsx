"use client";

import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { statusFor, tzOf } from "@/lib/data/select";
import { todayIn, toZoned } from "@/lib/dates";
import { burnup, digestText, planningLoad, standupDigest, type Digest } from "@/lib/sprint";
import { ranksAfter } from "@/lib/rank";
import type { HistoryRow, RetroItem, Space, Sprint, Task } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { TaskLine } from "../task/TaskRow";
import { Button, Card, cx, Empty, Input, Modal, Textarea } from "../ui";

const pts = (ts: Task[]) => ts.reduce((s, t) => s + Number(t.story_points ?? 0), 0);

/** A list of rows behind a chart point (FR-MTH-7: each chart opens its rows). */
export function RowsModal({ title, tasks, onClose }: { title: string; tasks: Task[]; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={title} wide>
      {tasks.length ? tasks.map((t) => <TaskLine key={t.id} t={t} showSpace={false} />) : <Empty>No items.</Empty>}
    </Modal>
  );
}

/** FR-MTH-7: scope against completed points per day. Click a day for its rows. */
export function Burnup({ s }: { s: Sprint }) {
  const { data } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const points = useMemo(() => burnup(s, data.tasks, today, tz), [s, data.tasks, today, tz]);
  const [day, setDay] = useState<string | null>(null);
  if (!points.length) return null;
  const doneBy = (d: string) => data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at && t.category === "done" && t.done_at && toZoned(t.done_at, tz).date <= d);
  return (
    <Card title="Burnup" actions={<span className="text-xs muted">Click a day to see what was done by then</span>}>
      <div className="h-56">
        <ResponsiveContainer>
          <LineChart data={points} onClick={(e) => { const d = (e as { activeLabel?: string } | null)?.activeLabel; if (d) setDay(String(d)); }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis dataKey="day" fontSize={11} tickFormatter={(d: string) => d.slice(5)} /><YAxis fontSize={11} /><Tooltip /><Legend />
            <Line type="stepAfter" dataKey="scope" stroke="#94a3b8" name="Scope" dot={false} />
            <Line type="monotone" dataKey="done" stroke="#16a34a" strokeWidth={2} name="Done" />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {day ? <RowsModal title={`Done by ${day}`} tasks={doneBy(day)} onClose={() => setDay(null)} /> : null}
    </Card>
  );
}

/** FR-MTH-10: sprint planning. What is selected against capacity. */
export function Planning({ s }: { s: Sprint }) {
  const { data } = useStore();
  const items = data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at && t.category !== "dropped");
  const load = planningLoad(s, data.tasks);
  const pct = load.capacity ? Math.min(100, Math.round((load.selected / load.capacity) * 100)) : 0;
  return (
    <Card title={`Planning · ${s.name}`}>
      <div className="mb-2 flex items-baseline justify-between text-sm">
        <span>{load.selected} pts selected{load.capacity != null ? ` of ${load.capacity} capacity` : " (no capacity set)"}</span>
        {load.over ? <span className="font-medium text-red-600">{load.over} pts over</span> : null}
      </div>
      {load.capacity ? (
        <div className="mb-3 h-2 overflow-hidden rounded bg-black/10 dark:bg-white/10" aria-hidden>
          <div className={cx("h-full", load.over ? "bg-red-500" : "bg-brand-500")} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {load.unpointed ? <p className="mb-2 text-xs text-amber-700">{load.unpointed} item{load.unpointed === 1 ? " has" : "s have"} no points.</p> : null}
      {items.length ? items.map((t) => <TaskLine key={t.id} t={t} showSpace={false} />) : <Empty>Nothing selected yet. Drag items onto this sprint in the Backlog.</Empty>}
    </Card>
  );
}

/** FR-MTH-10: the daily stand-up digest, from status changes since the last working day. */
export function Standup({ space, s }: { space: Space; s: Sprint }) {
  const { data, toast } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const ids = useMemo(() => data.tasks.filter((t) => t.sprint_id === s.id && !t.deleted_at).map((t) => t.id), [data.tasks, s.id]);
  const idKey = ids.join(",");
  useEffect(() => {
    if (!ids.length) { setHistory([]); return; }
    const since = new Date(Date.now() - 6 * 86_400_000).toISOString();
    supabase.from("pm_history").select("id, entity_type, entity_id, at, actor, changeset_id, action, changes")
      .eq("entity_type", "task").in("entity_id", ids.slice(0, 300)).gte("at", since).order("at")
      .then(({ data: rows }) => setHistory((rows ?? []) as HistoryRow[]));
     
  }, [idKey]);
  const digest: Digest | null = useMemo(() => (history ? standupDigest(data.tasks, history, today, tz, data.profile?.working_hours.days) : null), [history, data.tasks, today, tz, data.profile?.working_hours.days]);
  const copy = async () => {
    if (!digest) return;
    await navigator.clipboard.writeText(digestText(digest));
    toast({ text: "Digest copied", tone: "ok" });
  };
  return (
    <Card title="Stand-up" actions={<>
      <Button size="sm" onClick={copy} disabled={!digest}>Copy</Button>
      <Button size="sm" onClick={() => openAi({ action: "standup_digest", spaceId: space.id, focus: { entity: "sprint", id: s.id } })}>✨ Write it up</Button>
    </>}>
      {!digest ? <p className="text-sm muted">Loading…</p> : (
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          {([["Done", digest.done], ["Doing", digest.doing], ["Blocked", digest.blocked]] as const).map(([label, list]) => (
            <div key={label}>
              <div className="mb-1 text-xs font-semibold uppercase muted">{label} ({list.length})</div>
              {list.length ? <ul className="list-disc space-y-0.5 pl-4">{list.map((t) => <li key={t.id} className="truncate">{t.title}</li>)}</ul> : <p className="text-xs muted">Nothing</p>}
            </div>
          ))}
          <p className="text-xs muted sm:col-span-3">Changes since {digest.since}.</p>
        </div>
      )}
    </Card>
  );
}

/** FR-MTH-10: sprint review notes, beside the deliverables accepted in the sprint. */
export function Review({ s }: { s: Sprint }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const accepted = data.deliverables.filter((d) => d.space_id === s.space_id && !d.deleted_at && d.accepted_at && s.start_on
    && toZoned(d.accepted_at, tz).date >= s.start_on && (!s.end_on || toZoned(d.accepted_at, tz).date <= s.end_on));
  const done = data.tasks.filter((t) => t.sprint_id === s.id && t.category === "done" && !t.deleted_at);
  return (
    <Card title="Sprint review">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-semibold uppercase muted">Accepted deliverables ({accepted.length})</div>
          {accepted.length ? <ul className="list-disc pl-4 text-sm">{accepted.map((d) => <li key={d.id}>{d.name}{d.version > 1 ? ` (v${d.version})` : ""}</li>)}</ul> : <p className="text-xs muted">None accepted in this sprint yet.</p>}
          <div className="mb-1 mt-3 text-xs font-semibold uppercase muted">Done ({done.length} items, {pts(done)} pts)</div>
          <ul className="list-disc pl-4 text-sm">{done.slice(0, 15).map((t) => <li key={t.id} className="truncate">{t.title}</li>)}</ul>
        </div>
        <Textarea rows={8} aria-label="Review notes" placeholder="What was shown, feedback, what changes next" defaultValue={s.review_notes ?? ""}
          onBlur={(e) => e.target.value !== (s.review_notes ?? "") && apply([{ op: "update", entity: "sprint", id: s.id, fields: { review_notes: e.target.value || null } }], { label: "Review notes saved" })} />
      </div>
    </Card>
  );
}

const COLS: { id: RetroItem["col"]; label: string }[] = [
  { id: "well", label: "Went well" }, { id: "improve", label: "To improve" }, { id: "action", label: "Actions" },
];

/** FR-MTH-10: the retrospective board. An action becomes a task in one click. */
export function Retro({ s }: { s: Sprint }) {
  const { data, apply } = useStore();
  const items = s.retro_items ?? [];
  const [draft, setDraft] = useState<Record<string, string>>({});
  const save = (next: RetroItem[], label?: string) => apply([{ op: "update", entity: "sprint", id: s.id, fields: { retro_items: next } }], label ? { label } : { quiet: true });
  const add = async (col: RetroItem["col"]) => {
    const text = (draft[col] ?? "").trim();
    if (!text) return;
    if (await save([...items, { id: crypto.randomUUID(), col, text }])) setDraft({ ...draft, [col]: "" });
  };
  const toTask = async (it: RetroItem) => {
    const id = crypto.randomUUID();
    const last = data.tasks.filter((t) => t.space_id === s.space_id && !t.deleted_at).map((t) => t.rank).sort().at(-1) ?? null;
    await apply([
      { op: "create", entity: "task", id, fields: { space_id: s.space_id, title: it.text, status_id: statusFor(data, s.space_id, "todo"), rank: ranksAfter(last, 1)[0], source_label: `Retro: ${s.name}` } },
      { op: "update", entity: "sprint", id: s.id, fields: { retro_items: items.map((x) => (x.id === it.id ? { ...x, task_id: id } : x)) } },
    ], { label: "Action added as a task" });
  };
  return (
    <Card title="Retrospective">
      <div className="grid gap-3 md:grid-cols-3">
        {COLS.map((c) => (
          <section key={c.id} aria-label={c.label} className="rounded-lg bg-black/[0.03] p-2 dark:bg-white/5">
            <h4 className="mb-2 text-xs font-semibold uppercase muted">{c.label}</h4>
            <ul className="space-y-1.5">
              {items.filter((i) => i.col === c.id).map((it) => (
                <li key={it.id} className="group rounded-md bg-[var(--panel)] px-2 py-1.5 text-sm shadow-sm">
                  <div className="flex gap-2">
                    <span className="min-w-0 flex-1">{it.text}</span>
                    <button type="button" aria-label="Remove" className="text-xs muted opacity-0 group-hover:opacity-100" onClick={() => save(items.filter((x) => x.id !== it.id), "Removed")}>✕</button>
                  </div>
                  {c.id === "action" ? (
                    it.task_id
                      ? <span className="text-xs text-green-700">✓ task {data.tasks.find((t) => t.id === it.task_id)?.category === "done" ? "done" : "added"}</span>
                      : <button type="button" className="text-xs text-brand-600" onClick={() => toTask(it)}>Make it a task</button>
                  ) : null}
                </li>
              ))}
            </ul>
            <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); void add(c.id); }}>
              <Input aria-label={`Add to ${c.label}`} className="min-w-0 flex-1 py-1 text-sm" placeholder="Add…" value={draft[c.id] ?? ""} onChange={(e) => setDraft({ ...draft, [c.id]: e.target.value })} />
              <Button size="sm" type="submit">＋</Button>
            </form>
          </section>
        ))}
      </div>
    </Card>
  );
}
