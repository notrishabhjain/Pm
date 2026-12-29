"use client";

import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { addDays, daysBetween, dueToIso, formatDate, fromZoned, todayIn, toZoned } from "@/lib/dates";
import { wouldCycle } from "@/lib/deps";
import type { Op, Space } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { cx, Empty, Icon, Select } from "../ui";

/**
 * FR-DND-6, FR-DLV-5: a timeline drawn to scale. Drag a bar to move it, drag
 * its ends to change start and end, drag from the dot at its end onto another
 * bar to add a dependency. Dates snap to whole days. Items in a phase whose
 * gate has passed are locked until the gate is reopened.
 */

type Kind = "phase" | "deliverable" | "task";
interface Row { key: string; kind: Kind; id: string; label: string; start: string; end: string; milestone: boolean; locked: string | null; colour: string }
type Drag = { row: Row; mode: "move" | "start" | "end"; x0: number; delta: number } | { row: Row; mode: "link"; x: number; y: number };

const ROW_H = 40;
const LABEL_W = 200;
const ZOOM = { week: 28, month: 12, quarter: 5 } as const;

export function Gantt({ space }: { space: Space }) {
  const { data, apply, toast } = useStore();
  const { openTask } = useUi();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [zoom, setZoom] = useState<keyof typeof ZOOM>("month");
  const [drag, setDrag] = useState<Drag | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dayW = ZOOM[zoom];

  const rows = useMemo<Row[]>(() => {
    const phases = data.phases.filter((p) => p.space_id === space.id && !p.deleted_at).sort((a, b) => a.position - b.position);
    const passed = new Map(phases.filter((p) => p.gate_state === "passed").map((p) => [p.id, p.name]));
    const lock = (phaseId: string | null) => (phaseId && passed.has(phaseId) ? `The ${passed.get(phaseId)} gate has passed. Reopen it to change dates.` : null);
    const out: Row[] = [];
    for (const p of phases) {
      if (!p.start_on || !p.end_on) continue;
      out.push({ key: `phase:${p.id}`, kind: "phase", id: p.id, label: p.name, start: p.start_on, end: p.end_on, milestone: false, locked: lock(p.id), colour: p.gate_state === "passed" ? "bg-ok" : p.gate_state === "failed" ? "bg-bad" : "bg-brand" });
    }
    for (const d of data.deliverables.filter((x) => x.space_id === space.id && !x.deleted_at && x.due_at && x.status !== "dropped").sort((a, b) => a.due_at!.localeCompare(b.due_at!))) {
      const due = toZoned(d.due_at!, tz).date;
      const start = d.start_on && d.start_on <= due ? d.start_on : due;
      out.push({ key: `deliverable:${d.id}`, kind: "deliverable", id: d.id, label: d.name, start, end: due, milestone: !d.start_on || d.type === "milestone", locked: lock(d.phase_id), colour: d.status === "accepted" ? "bg-ok" : "rj-hue-blue bg-hue" });
    }
    for (const t of data.tasks.filter((x) => x.space_id === space.id && !x.deleted_at && x.due_at && x.item_type !== "subtask" && x.category !== "dropped")
      .sort((a, b) => a.due_at!.localeCompare(b.due_at!)).slice(0, 80)) {
      const due = toZoned(t.due_at!, tz).date;
      const s = t.start_at ? toZoned(t.start_at, tz).date : due;
      out.push({ key: `task:${t.id}`, kind: "task", id: t.id, label: t.title, start: s <= due ? s : due, end: due, milestone: !t.start_at, locked: lock(t.phase_id), colour: t.category === "done" ? "bg-soft" : t.item_type === "epic" ? "rj-hue-rose bg-hue" : "rj-hue-indigo bg-hue" });
    }
    return out;
  }, [data.phases, data.deliverables, data.tasks, space.id, tz]);

  const all = rows.flatMap((r) => [r.start, r.end]).concat(today, space.start_date ?? today, space.target_date ?? today).sort();
  const from = addDays(all[0] ?? today, -3);
  const to = addDays(all.at(-1) ?? addDays(today, 30), 7);
  const span = daysBetween(from, to) + 1;
  const x = (d: string) => daysBetween(from, d) * dayW;
  const index = new Map(rows.map((r, i) => [r.key, i]));

  const deps = data.links.filter((l) => !l.deleted_at && l.kind === "blocks" && index.has(`${l.from_type}:${l.from_id}`) && index.has(`${l.to_type}:${l.to_id}`));

  // the dates a row would have with the current drag applied
  const shown = (r: Row): { start: string; end: string } => {
    if (!drag || drag.mode === "link" || drag.row.key !== r.key) return r;
    const n = drag.delta;
    if (drag.mode === "move") return { start: addDays(r.start, n), end: addDays(r.end, n) };
    if (drag.mode === "start") return { start: addDays(r.start, n) <= r.end ? addDays(r.start, n) : r.end, end: r.end };
    return { start: r.start, end: addDays(r.end, n) >= r.start ? addDays(r.end, n) : r.start };
  };

  const commit = async (r: Row, start: string, end: string) => {
    if (start === r.start && end === r.end) return;
    let op: Op;
    if (r.kind === "phase") op = { op: "update", entity: "phase", id: r.id, fields: { start_on: start, end_on: end } };
    else if (r.kind === "deliverable") {
      const d = data.deliverables.find((x) => x.id === r.id)!;
      op = { op: "update", entity: "deliverable", id: r.id, fields: { due_at: dueToIso(end, null, tz).due_at, ...(d.start_on || start !== end ? { start_on: start } : {}) } };
    } else {
      const t = data.tasks.find((x) => x.id === r.id)!;
      const time = t.due_has_time && t.due_at ? toZoned(t.due_at, tz).time : null;
      op = { op: "update", entity: "task", id: r.id, fields: {
        ...dueToIso(end, time, tz),
        ...(t.start_at || start !== end ? { start_at: fromZoned(start, t.start_at ? toZoned(t.start_at, tz).time : "09:00", tz) } : {}),
      } };
    }
    await apply([op], { label: `${r.label}: ${start === end ? formatDate(end) : `${formatDate(start)} – ${formatDate(end)}`}` });
  };

  const onDown = (e: RPointerEvent, row: Row, mode: "move" | "start" | "end" | "link") => {
    e.stopPropagation();
    if (mode !== "link" && row.locked) { toast({ text: row.locked }); return; }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag(mode === "link" ? { row, mode, x: e.clientX, y: e.clientY } : { row, mode, x0: e.clientX, delta: 0 });
  };
  const onMove = (e: RPointerEvent) => {
    if (!drag) return;
    if (drag.mode === "link") setDrag({ ...drag, x: e.clientX, y: e.clientY });
    else setDrag({ ...drag, delta: Math.round((e.clientX - drag.x0) / dayW) });
  };
  const onUp = async (e: RPointerEvent) => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.mode !== "link") {
      if (d.delta === 0) {
        if (d.mode === "move" && d.row.kind === "task") openTask(d.row.id);
        return;
      }
      const n = d.delta;
      const next = d.mode === "move" ? { start: addDays(d.row.start, n), end: addDays(d.row.end, n) }
        : d.mode === "start" ? { start: addDays(d.row.start, n) <= d.row.end ? addDays(d.row.start, n) : d.row.end, end: d.row.end }
        : { start: d.row.start, end: addDays(d.row.end, n) >= d.row.start ? addDays(d.row.end, n) : d.row.start };
      await commit(d.row, next.start, next.end);
      return;
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-row]") as HTMLElement | null;
    const target = el ? rows.find((r) => r.key === el.dataset.row) : undefined;
    if (!target || target.key === d.row.key) return;
    if (d.row.kind === "phase" || target.kind === "phase") { toast({ text: "Dependencies link tasks and deliverables, not phases." }); return; }
    const links = data.links.filter((l) => !l.deleted_at);
    if (links.some((l) => l.kind === "blocks" && l.from_id === d.row.id && l.to_id === target.id)) return;
    if (wouldCycle(d.row.id, target.id, links)) { toast({ text: "That would make a loop of dependencies.", tone: "error" }); return; }
    await apply([{ op: "create", entity: "link", fields: { from_type: d.row.kind, from_id: d.row.id, to_type: target.kind, to_id: target.id, kind: "blocks" } }],
      { label: `${d.row.label} now blocks ${target.label}` });
  };

  if (!rows.length) return <Empty>Give phases dates, and deliverables or tasks due dates, to see them here.</Empty>;

  const width = span * dayW;
  const height = rows.length * ROW_H;
  const months: { day: string; label: string }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (d === from || d.endsWith("-01") || (zoom === "week" && new Date(`${d}T12:00:00`).getDay() === 1)) {
      months.push({ day: d, label: zoom === "week" ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" }) });
    }
  }
  const boxRect = box.current?.getBoundingClientRect();

  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-sm muted">
        <span>Drag a bar to move it, its ends to change dates, or the dot at its end onto another bar to add a dependency.</span>
        <span className="flex-1" />
        <Select aria-label="Zoom" value={zoom} onChange={(e) => setZoom(e.target.value as keyof typeof ZOOM)} className="text-sm">
          <option value="week">Days</option><option value="month">Weeks</option><option value="quarter">Months</option>
        </Select>
      </div>
      <div className="panel flex overflow-hidden" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
        <div className="shrink-0 border-r line" style={{ width: LABEL_W }}>
          <div className="h-8 border-b line" />
          {rows.map((r) => (
            <div key={r.key} className="flex items-center gap-2 px-3 text-sm" style={{ height: ROW_H }} title={r.label}>
              <span className="muted"><Icon name={r.kind === "phase" ? "flag" : r.kind === "deliverable" ? "package" : "square-check"} className="size-4" /></span>
              <span className="truncate">{r.label}</span>
              {r.locked ? <span title={r.locked} aria-label="Locked"><Icon name="lock" className="size-4" /></span> : null}
            </div>
          ))}
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div ref={box} className="relative select-none" style={{ width, height: height + 32 }}>
            <div className="relative h-8 border-b line">
              {months.filter((m, i) => !months[i + 1] || x(months[i + 1].day) - x(m.day) > 76).map((m) => <span key={m.day} className="absolute top-1 whitespace-nowrap text-sm muted" style={{ left: x(m.day) + 2 }}>{m.label}</span>)}
            </div>
            {months.map((m) => <div key={`g${m.day}`} className="absolute bottom-0 top-8 w-px bg-edge" style={{ left: x(m.day) }} aria-hidden />)}
            <div className="absolute bottom-0 top-8 w-px bg-bad" style={{ left: x(today) + dayW / 2 }} title="Today" aria-hidden />
            <svg className="pointer-events-none absolute left-0 top-8" width={width} height={height} aria-hidden>
              <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="var(--rj-muted)" /></marker></defs>
              {deps.map((l) => {
                const a = rows[index.get(`${l.from_type}:${l.from_id}`)!];
                const b = rows[index.get(`${l.to_type}:${l.to_id}`)!];
                const ax = x(shown(a).end) + dayW, ay = index.get(a.key)! * ROW_H + ROW_H / 2;
                const bx = x(shown(b).start), by = index.get(b.key)! * ROW_H + ROW_H / 2;
                const late = shown(b).start <= shown(a).end;
                return <path key={l.id} d={`M${ax},${ay} C${ax + 16},${ay} ${bx - 16},${by} ${bx},${by}`} fill="none" stroke={late ? "var(--rj-bad)" : "var(--rj-muted)"} strokeWidth={1.2} markerEnd="url(#arr)" />;
              })}
              {drag?.mode === "link" && boxRect ? (
                <line x1={x(drag.row.end) + dayW} y1={index.get(drag.row.key)! * ROW_H + ROW_H / 2} x2={drag.x - boxRect.left} y2={drag.y - boxRect.top - 32} stroke="var(--rj-accent)" strokeDasharray="4 3" />
              ) : null}
            </svg>
            <div className="absolute left-0 right-0 top-8">
              {rows.map((r) => {
                const s = shown(r);
                const left = x(s.start);
                const w = (daysBetween(s.start, s.end) + 1) * dayW;
                return (
                  <div key={r.key} data-row={r.key} className="relative" style={{ height: ROW_H }}>
                    {r.milestone && s.start === s.end ? (
                      <div className={cx("absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rotate-45", r.colour, r.locked ? "cursor-not-allowed" : "cursor-grab")}
                        style={{ left: left + dayW / 2 - 7 }} title={`${r.label} · ${formatDate(s.end)}`}
                        onPointerDown={(e) => onDown(e, r, "move")} role="img" aria-label={`${r.label}, ${formatDate(s.end)}`} />
                    ) : (
                      <div className={cx("group absolute top-1 flex items-center overflow-hidden rounded-sm text-sm font-semibold text-brand-ink", r.colour, r.locked ? "cursor-not-allowed opacity-80" : "cursor-grab")}
                        style={{ left, width: w, height: ROW_H - 8 }} title={`${r.label} · ${formatDate(s.start)} – ${formatDate(s.end)}`}
                        onPointerDown={(e) => onDown(e, r, "move")}>
                        <span className="absolute inset-y-0 left-0 w-2 cursor-ew-resize bg-backdrop opacity-0 group-hover:opacity-100" onPointerDown={(e) => onDown(e, r, "start")} aria-hidden />
                        <span className="truncate px-2">{w > 60 ? r.label : ""}</span>
                        <span className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-backdrop opacity-0 group-hover:opacity-100" onPointerDown={(e) => onDown(e, r, "end")} aria-hidden />
                      </div>
                    )}
                    {r.kind !== "phase" ? (
                      <span className="absolute top-1/2 size-3 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-surface bg-field"
                        style={{ left: x(s.end) + dayW + 2 }} title="Drag onto another bar: this blocks that" onPointerDown={(e) => onDown(e, r, "link")} aria-hidden />
                    ) : null}
                    {drag && drag.mode !== "link" && drag.row.key === r.key && drag.delta ? (
                      <span className="absolute top-0 z-10 whitespace-nowrap rounded-sm bg-ink px-2 text-sm font-semibold text-page" style={{ left: left + w + 14 }}>
                        {formatDate(s.start)} – {formatDate(s.end)}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {deps.some((l) => {
        const a = rows[index.get(`${l.from_type}:${l.from_id}`)!], b = rows[index.get(`${l.to_type}:${l.to_id}`)!];
        return b.start <= a.end;
      }) ? <p className="mt-2 text-sm text-bad">Red links start before the item they depend on ends.</p> : null}
    </div>
  );
}
