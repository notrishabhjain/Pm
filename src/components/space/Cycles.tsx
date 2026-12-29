"use client";

import { useMemo, useState } from "react";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { formatDate, todayIn } from "@/lib/dates";
import { compareRank, rankBetween } from "@/lib/rank";
import {
  appetiteUse, BET_STATUS_LABEL, betScope, cycleClock, HILL_LABEL, hillPhase, hillPoint, nextCycle,
} from "@/lib/shapeup";
import type { Bet, Space, Sprint, Task } from "@/lib/types";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { Badge, Button, Card, cx, Empty, Field, Input, Modal, Select, Textarea } from "@/components/ui";

/**
 * FR-MTH-11: Shape Up. Fixed-length cycles with a bet list. Shape pitches,
 * bet on them for a cycle, move each bet along the hill as the unknowns are
 * solved, and drag scope tasks onto the bet they belong to. When a cycle
 * closes, bets that did not ship go back to shaping instead of rolling over.
 */
export function Cycles({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const cycles = useMemo(() => data.sprints.filter((s) => s.space_id === space.id && s.kind === "cycle")
    .sort((a, b) => (b.start_on ?? "").localeCompare(a.start_on ?? "")), [data.sprints, space.id]);
  const all = data.sprints.filter((s) => s.space_id === space.id);
  const bets = useMemo(() => data.bets.filter((b) => b.space_id === space.id).sort(compareRank), [data.bets, space.id]);
  const current = cycles.find((c) => c.status === "active") ?? cycles.find((c) => c.status === "planned") ?? cycles[0];
  const [shown, setShown] = useState<string | null>(null);
  const cycle = cycles.find((c) => c.id === shown) ?? current;
  const [pitch, setPitch] = useState<Bet | "new" | null>(null);

  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const over = String(e.over?.id ?? "");
      if (!t || !over.startsWith("bet:")) return;
      const betId = over.slice(4) === "none" ? null : over.slice(4);
      if (t.bet_id === betId) return;
      const fields: Record<string, unknown> = { bet_id: betId };
      if (t.space_id !== space.id) fields.space_id = space.id;
      const b = bets.find((x) => x.id === betId);
      void apply([{ op: "update", entity: "task", id: t.id, fields }], { label: b ? `${t.title} → ${b.title}` : `${t.title}: off its bet` });
    },
  });

  const planNext = async () => {
    const n = nextCycle(all, today);
    await apply([
      { op: "create", entity: "sprint", fields: { space_id: space.id, kind: "cycle", name: `Cycle ${n.number}`, start_on: n.start, end_on: n.end } },
      { op: "create", entity: "sprint", fields: { space_id: space.id, kind: "cooldown", name: `Cool-down ${n.number}`, start_on: n.coolStart, end_on: n.coolEnd } },
    ], { label: `Cycle ${n.number} planned: ${formatDate(n.start)} to ${formatDate(n.end)}` });
  };

  const cycleBets = cycle ? bets.filter((b) => b.cycle_id === cycle.id) : [];
  const pitches = bets.filter((b) => !b.cycle_id && b.status === "shaped");
  const loose = data.tasks.filter((t) => t.space_id === space.id && isOpenTask(t) && !t.bet_id && t.item_type !== "epic");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {cycles.length ? (
          <Select aria-label="Cycle" value={cycle?.id ?? ""} onChange={(e) => setShown(e.target.value)}>
            {cycles.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.status === "active" ? "running" : c.status}</option>)}
          </Select>
        ) : null}
        <Button onClick={planNext}>Plan the next cycle</Button>
        <Button onClick={() => setPitch("new")}>New pitch</Button>
        <span className="text-sm muted">Six weeks building, two weeks cool-down. Change dates on a cycle before it starts.</span>
      </div>

      {cycle ? <CycleCard cycle={cycle} bets={cycleBets} today={today} /> : (
        <Empty>No cycle yet. Plan the next cycle, shape a pitch or two, then bet on them.</Empty>
      )}

      {cycle && cycleBets.length ? <HillChart bets={cycleBets} /> : null}

      {cycle ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {cycleBets.map((b) => <BetCard key={b.id} bet={b} tasks={data.tasks} onEdit={() => setPitch(b)} />)}
          {!cycleBets.length ? <Empty>Nothing bet on this cycle yet. Bet on a pitch below.</Empty> : null}
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title={`Pitches · ${pitches.length}`}>
          {pitches.length ? (
            <ul className="divide-y line">
              {pitches.map((b) => (
                <li key={b.id} className="py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="font-semibold hover:underline min-h-11 underline-offset-4" onClick={() => setPitch(b)}>{b.title}</button>
                    <Badge>{b.appetite_weeks} wk appetite</Badge>
                    {cycles.filter((c) => c.status !== "closed").length ? (
                      <Select aria-label={`Bet ${b.title} on a cycle`} value="" className="ml-auto text-sm"
                        onChange={(e) => e.target.value && void apply([{ op: "update", entity: "bet", id: b.id, fields: { cycle_id: e.target.value, status: "bet", breaker_note: null } }], { label: `Bet on: ${b.title}` })}>
                        <option value="">Bet on…</option>
                        {cycles.filter((c) => c.status !== "closed").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                    ) : null}
                  </div>
                  {b.problem ? <p className="mt-1 text-sm muted">{b.problem}</p> : null}
                  {b.breaker_note ? <p className="mt-1 text-sm text-warn">{b.breaker_note}</p> : null}
                </li>
              ))}
            </ul>
          ) : <Empty>No shaped pitches waiting.</Empty>}
        </Card>
        <LooseScope tasks={loose} />
      </div>

      {pitch ? <PitchEditor space={space} bet={pitch === "new" ? null : pitch} bets={bets} onClose={() => setPitch(null)} /> : null}
    </div>
  );
}

function CycleCard({ cycle, bets, today }: { cycle: Sprint; bets: Bet[]; today: string }) {
  const { apply, data } = useStore();
  const clock = cycleClock(cycle, today);
  const use = appetiteUse(bets, cycle);
  const active = data.sprints.find((s) => s.space_id === cycle.space_id && s.status === "active" && s.id !== cycle.id);
  const [confirm, setConfirm] = useState(false);
  const unshipped = bets.filter((b) => b.status === "bet" || b.status === "building");
  return (
    <Card title={cycle.name} actions={
      <div className="flex gap-2">
        {cycle.status === "planned" ? (
          <Button size="sm" tone="primary" disabled={!!active} title={active ? `${active.name} is still running` : undefined}
            onClick={() => void apply([{ op: "update", entity: "sprint", id: cycle.id, fields: { status: "active" } }], { label: `${cycle.name} started` })}>Start</Button>
        ) : null}
        {cycle.status === "active" ? <Button size="sm" onClick={() => setConfirm(true)}>Close the cycle</Button> : null}
      </div>
    }>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-base">
        <span>{formatDate(cycle.start_on)} to {formatDate(cycle.end_on)}</span>
        {cycle.status !== "planned" ? <Badge title="A cycle's end cannot move once it has started">Fixed end</Badge> : null}
        {clock && cycle.status === "active" ? (
          <span>{clock.over ? "Past its end: close it" : `Week ${clock.week} of ${clock.weeks} · ${clock.daysLeft} day${clock.daysLeft === 1 ? "" : "s"} left`}</span>
        ) : null}
        <span className={cx(use.over && "text-bad")}>{use.weeks} of {use.length} weeks bet{use.over ? " (more than the cycle holds)" : ""}</span>
      </div>
      {cycle.status === "planned" ? (
        <div className="mt-2 flex flex-wrap gap-2 text-base">
          <Field label="Starts"><Input type="date" value={cycle.start_on ?? ""} onChange={(e) => void apply([{ op: "update", entity: "sprint", id: cycle.id, fields: { start_on: e.target.value || null } }], { quiet: true })} /></Field>
          <Field label="Ends"><Input type="date" value={cycle.end_on ?? ""} onChange={(e) => void apply([{ op: "update", entity: "sprint", id: cycle.id, fields: { end_on: e.target.value || null } }], { quiet: true })} /></Field>
        </div>
      ) : null}
      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Close ${cycle.name}?`} footer={
        <>
          <Button onClick={() => setConfirm(false)}>Not yet</Button>
          <Button tone="primary" onClick={async () => {
            await apply([{ op: "update", entity: "sprint", id: cycle.id, fields: { status: "closed" } }], { label: `${cycle.name} closed` });
            setConfirm(false);
          }}>Close it</Button>
        </>
      }>
        {unshipped.length ? (
          <>
            <p className="text-base">These did not ship. They go back to the pitches to be reshaped; they do not roll into the next cycle:</p>
            <ul className="mt-2 list-disc pl-5 text-base">{unshipped.map((b) => <li key={b.id}>{b.title}</li>)}</ul>
          </>
        ) : <p className="text-base">Every bet shipped or was dropped.</p>}
      </Modal>
    </Card>
  );
}

function HillChart({ bets }: { bets: Bet[] }) {
  const w = 640;
  const h = 170;
  const path = Array.from({ length: 51 }, (_, i) => hillPoint(i * 2, w, h)).map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const colours = ["var(--rj-c1)", "var(--rj-c2)", "var(--rj-c3)", "var(--rj-c4)"];
  return (
    <Card title="Hill chart">
      <svg viewBox={`0 0 ${w} ${h + 22}`} className="w-full" role="img" aria-label="Hill chart of this cycle's bets">
        <path d={path} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={2} />
        <line x1={w / 2} x2={w / 2} y1={8} y2={h} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="4 4" />
        <text x={w * 0.25} y={h + 16} textAnchor="middle" style={{ fontSize: "var(--rj-t-s)" }} fill="var(--rj-muted)">Figuring it out</text>
        <text x={w * 0.75} y={h + 16} textAnchor="middle" style={{ fontSize: "var(--rj-t-s)" }} fill="var(--rj-muted)">Making it happen</text>
        {bets.map((b, i) => {
          const p = hillPoint(b.hill, w, h);
          const c = colours[i % colours.length];
          return (
            <g key={b.id}>
              <circle cx={p.x} cy={p.y} r={7} fill={c}><title>{`${b.title}: ${HILL_LABEL[hillPhase(b.hill)]}`}</title></circle>
              <text x={p.x} y={p.y - 11 - (i % 2) * 18} textAnchor="middle" style={{ fontSize: "var(--rj-t-s)" }} fontWeight={600} fill="currentColor">{b.title.length > 24 ? b.title.slice(0, 23) + "…" : b.title}</text>
            </g>
          );
        })}
      </svg>
    </Card>
  );
}

function BetCard({ bet, tasks, onEdit }: { bet: Bet; tasks: Task[]; onEdit: () => void }) {
  const { apply } = useStore();
  const { setNodeRef, isOver } = useDroppable({ id: `bet:${bet.id}`, data: { type: "bet" } });
  const scope = betScope(bet, tasks);
  const items = tasks.filter((t) => t.bet_id === bet.id && !t.deleted_at).sort(compareRank);
  const [hill, setHill] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const set = (fields: Record<string, unknown>, label?: string) =>
    void apply([{ op: "update", entity: "bet", id: bet.id, fields }], label ? { label } : { quiet: true });
  return (
    <section ref={setNodeRef} aria-label={`Bet: ${bet.title}`} className={cx("panel p-3", isOver && "ring-2 ring-brand")}>
      <header className="flex flex-wrap items-center gap-2">
        <button className="font-semibold hover:underline min-h-11 underline-offset-4" onClick={onEdit}>{bet.title}</button>
        <Badge>{bet.appetite_weeks} wk</Badge>
        <Select aria-label="Bet status" className="ml-auto text-sm" value={bet.status}
          onChange={(e) => set({ status: e.target.value, ...(e.target.value === "shipped" ? { hill: 100 } : {}) }, `${bet.title}: ${BET_STATUS_LABEL[e.target.value as Bet["status"]]}`)}>
          {(["bet", "building", "shipped", "dropped"] as const).map((s) => <option key={s} value={s}>{BET_STATUS_LABEL[s]}</option>)}
        </Select>
      </header>
      <label className="mt-2 block text-sm">
        <span className="muted">Hill: {HILL_LABEL[hillPhase(hill ?? bet.hill)]}</span>
        <input type="range" min={0} max={100} step={5} value={hill ?? bet.hill} className="w-full"
          aria-label={`Hill position for ${bet.title}`}
          onChange={(e) => setHill(Number(e.target.value))}
          onPointerUp={() => { if (hill !== null && hill !== bet.hill) set({ hill }, `${bet.title}: ${HILL_LABEL[hillPhase(hill)]}`); setHill(null); }}
          onKeyUp={() => { if (hill !== null && hill !== bet.hill) set({ hill }); setHill(null); }} />
      </label>
      <p className="text-sm muted">Scope: {scope.done} of {scope.total} done. Drag tasks here to add them to this bet.</p>
      <div className="mt-1">
        {items.length ? items.map((t) => <DraggableTaskRow key={t.id} t={t} showSpace={false} compact />) : null}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        const last = items.at(-1)?.rank ?? null;
        await apply([{ op: "create", entity: "task", fields: { title: title.trim(), space_id: bet.space_id, bet_id: bet.id, rank: rankBetween(last, null) } }], { label: "Scope added" });
        setTitle("");
      }}>
        <Input aria-label={`New scope task for ${bet.title}`} placeholder="Add a scope task" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Button type="submit" size="sm">Add</Button>
      </form>
    </section>
  );
}

function LooseScope({ tasks }: { tasks: Task[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: "bet:none", data: { type: "bet" } });
  return (
    <section ref={setNodeRef} aria-label="Tasks on no bet" className={cx("panel p-3", isOver && "ring-2 ring-brand")}>
      <h3 className="mb-1 text-base font-semibold">Not on a bet · {tasks.length}</h3>
      <p className="mb-1 text-sm muted">Drag onto a bet above. Drop a task here to take it off its bet.</p>
      {tasks.length ? tasks.slice(0, 40).map((t) => <DraggableTaskRow key={t.id} t={t} showSpace={false} compact />) : <Empty>Every open task is on a bet.</Empty>}
    </section>
  );
}

function PitchEditor({ space, bet, bets, onClose }: { space: Space; bet: Bet | null; bets: Bet[]; onClose: () => void }) {
  const { apply } = useStore();
  const [f, setF] = useState({
    title: bet?.title ?? "", problem: bet?.problem ?? "", solution: bet?.solution ?? "", rabbit_holes: bet?.rabbit_holes ?? "",
    no_gos: bet?.no_gos ?? "", appetite_weeks: bet?.appetite_weeks ?? 6,
  });
  const save = async () => {
    if (!f.title.trim()) return;
    const fields = { ...f, title: f.title.trim(), problem: f.problem || null, solution: f.solution || null, rabbit_holes: f.rabbit_holes || null, no_gos: f.no_gos || null };
    const ok = bet
      ? await apply([{ op: "update", entity: "bet", id: bet.id, fields }], { label: "Pitch saved" })
      : await apply([{ op: "create", entity: "bet", fields: { ...fields, space_id: space.id, status: "shaped", rank: rankBetween(bets.at(-1)?.rank ?? null, null) } }], { label: "Pitch shaped" });
    if (ok) onClose();
  };
  return (
    <Modal open onClose={onClose} title={bet ? "Pitch" : "New pitch"} wide footer={
      <>
        {bet ? <Button tone="danger" className="mr-auto" onClick={async () => { await apply([{ op: "delete", entity: "bet", id: bet.id }], { label: "Pitch deleted" }); onClose(); }}>Delete</Button> : null}
        <Button onClick={onClose}>Cancel</Button>
        <Button tone="primary" onClick={save} disabled={!f.title.trim()}>Save</Button>
      </>
    }>
      <div className="grid gap-3 md:grid-cols-[1fr_10rem]">
        <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></Field>
        <Field label="Appetite" hint="Weeks you are willing to spend; 1-2 is a small batch">
          <Select value={f.appetite_weeks} onChange={(e) => setF({ ...f, appetite_weeks: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} week{n > 1 ? "s" : ""}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Problem"><Textarea rows={3} value={f.problem} onChange={(e) => setF({ ...f, problem: e.target.value })} /></Field>
      <Field label="Solution (the shaped approach)"><Textarea rows={3} value={f.solution} onChange={(e) => setF({ ...f, solution: e.target.value })} /></Field>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Rabbit holes"><Textarea rows={2} value={f.rabbit_holes} onChange={(e) => setF({ ...f, rabbit_holes: e.target.value })} /></Field>
        <Field label="No-gos"><Textarea rows={2} value={f.no_gos} onChange={(e) => setF({ ...f, no_gos: e.target.value })} /></Field>
      </div>
      {bet?.breaker_note ? <p className="text-sm text-warn">{bet.breaker_note}</p> : null}
    </Modal>
  );
}
