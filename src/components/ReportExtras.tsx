"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Chart } from "./Chart";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { personName, tzOf } from "@/lib/data/select";
import { formatDate, todayIn } from "@/lib/dates";
import { compareMeasures, personalMetrics, sprintPeriods, type Measure } from "@/lib/report/compare";
import { PERIOD_LABEL, previousPeriod, resolvePeriod, type Period, type PeriodPreset } from "@/lib/report/periods";
import type { CommitmentChange } from "@/lib/types";
import { TaskLine } from "./task/TaskRow";
import { Card, cx, Empty, Input, Modal, Select, Stat } from "./ui";

type Changes = Pick<CommitmentChange, "id" | "commitment_id" | "at">[];

function useChanges(sinceDays: number): Changes | null {
  const [rows, setRows] = useState<Changes | null>(null);
  useEffect(() => {
    const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString();
    supabase.from("pm_commitment_change").select("id, commitment_id, at").gte("at", since).order("at").limit(5000)
      .then(({ data }) => setRows((data ?? []) as Changes));
  }, [sinceDays]);
  return rows;
}

/** The rows behind a number. */
function Rows({ title, kind, ids, onClose }: { title: string; kind: "task" | "commitment"; ids: string[]; onClose: () => void }) {
  const { data } = useStore();
  const tz = tzOf(data);
  return (
    <Modal open wide onClose={onClose} title={`${title} (${ids.length})`}>
      {!ids.length ? <Empty>None.</Empty> : kind === "task"
        ? ids.map((id) => data.tasks.find((t) => t.id === id)).filter((t) => !!t).map((t) => <TaskLine key={t!.id} t={t!} />)
        : (
          <ul className="divide-y line text-base">
            {ids.map((id) => data.commitments.find((c) => c.id === id)).filter((c) => !!c).map((c) => (
              <li key={c!.id} className="flex gap-2 py-2">
                <span className="text-sm muted">{c!.direction === "owe" ? "I owe" : "Owed"}</span>
                <Link href={`/commitments?id=${c!.id}`} className="min-w-0 flex-1 break-words hover:underline inline-flex min-h-11 items-center underline-offset-4">{c!.what}</Link>
                <span className="text-sm muted">{personName(data, c!.person_id)}</span>
                <span className="text-sm muted">{c!.status}{c!.slip_count ? ` · slipped ${c!.slip_count}×` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      {kind === "task" ? <p className="mt-2 text-sm muted">Times are in {tz}.</p> : null}
    </Modal>
  );
}

/** FR-RPT-10: this period against the one before (or a sprint against the last). Every number opens its rows. */
export function Compare() {
  const { data } = useStore();
  const tz = tzOf(data);
  const [mode, setMode] = useState<"period" | "sprint">("period");
  const [preset, setPreset] = useState<PeriodPreset>("last_week");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sprintId, setSprintId] = useState("");
  const [open, setOpen] = useState<{ m: Measure; which: "current" | "previous" } | null>(null);
  const changes = useChanges(800);

  const periods: { cur: Period; prev: Period } | null = useMemo(() => {
    if (mode === "sprint") return sprintId ? sprintPeriods(data.sprints, sprintId) : null;
    const cur = resolvePeriod(preset, { tz, weekStart: data.profile?.week_start ?? 1, from: from || undefined, to: to || undefined });
    return { cur, prev: previousPeriod(cur) };
  }, [mode, sprintId, data.sprints, preset, tz, data.profile?.week_start, from, to]);
  const scoped = mode === "sprint" && sprintId ? data.sprints.find((s) => s.id === sprintId)?.space_id ?? null : null;
  const measures = useMemo(() => (periods && changes ? compareMeasures({
    tasks: scoped ? data.tasks.filter((t) => t.space_id === scoped) : data.tasks,
    commitments: scoped ? data.commitments.filter((c) => c.space_id === scoped) : data.commitments,
    changes,
  }, periods.cur, periods.prev, tz) : []), [periods, changes, data.tasks, data.commitments, scoped, tz]);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-2 text-base">
          <Select aria-label="Compare" value={mode} onChange={(e) => setMode(e.target.value as "period" | "sprint")}>
            <option value="period">A period against the one before</option>
            <option value="sprint">A sprint against the one before</option>
          </Select>
          {mode === "period" ? (
            <>
              <Select aria-label="Period" value={preset} onChange={(e) => setPreset(e.target.value as PeriodPreset)}>
                {Object.entries(PERIOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              {preset === "custom" ? <>
                <Input type="date" aria-label="From" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
                <Input type="date" aria-label="To" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
              </> : null}
            </>
          ) : (
            <Select aria-label="Sprint" value={sprintId} onChange={(e) => setSprintId(e.target.value)}>
              <option value="">Choose a sprint…</option>
              {data.sprints.filter((s) => s.start_on && s.end_on).sort((a, b) => (b.start_on ?? "").localeCompare(a.start_on ?? "")).map((s) => (
                <option key={s.id} value={s.id}>{data.spaces.find((x) => x.id === s.space_id)?.name}: {s.name}</option>
              ))}
            </Select>
          )}
        </div>
        {periods ? <p className="mt-2 text-sm muted">{formatDate(periods.cur.from)} – {formatDate(periods.cur.to)} against {formatDate(periods.prev.from)} – {formatDate(periods.prev.to)}{periods.prev.label && mode === "sprint" ? ` (${periods.prev.label})` : ""}</p> : null}
      </Card>
      {!periods ? <Empty>Choose a sprint with dates.</Empty> : !changes ? <p className="text-base muted">Loading…</p> : (
        <div className="panel overflow-x-auto">
          <table className="sheet-table text-base">
            <thead><tr className="border-b line text-left text-sm muted"><th className="px-3 py-2">Measure</th><th>This</th><th>Before</th><th>Change</th></tr></thead>
            <tbody>
              {measures.map((m) => {
                const d = m.current.length - m.previous.length;
                const good = d === 0 ? null : (d > 0) === (m.better === "up");
                return (
                  <tr key={m.key} className="border-b line">
                    <td className="px-3 py-2">{m.label}</td>
                    <td><button type="button" className="font-semibold text-brand inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline" onClick={() => setOpen({ m, which: "current" })}>{m.current.length}</button></td>
                    <td><button type="button" className="text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" onClick={() => setOpen({ m, which: "previous" })}>{m.previous.length}</button></td>
                    <td className={cx("tabular-nums", good === true && "text-ok", good === false && "text-bad")}>{d > 0 ? `+${d}` : d}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open ? <Rows title={`${open.m.label}, ${open.which === "current" ? "this period" : "before"}`} kind={open.m.kind} ids={open.m[open.which]} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

/** FR-RPT-11: how I am doing, over 4, 12 or 52 weeks. Every row opens its items. */
export function MyMetrics() {
  const { data } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [weeks, setWeeks] = useState(12);
  const changes = useChanges(weeks * 7 + 7);
  const [open, setOpen] = useState<{ title: string; kind: "task" | "commitment"; ids: string[] } | null>(null);
  const m = useMemo(() => (changes ? personalMetrics({ tasks: data.tasks, commitments: data.commitments, changes, people: data.people, spaces: data.spaces }, weeks, today, tz, data.profile?.week_start ?? 1) : null),
    [changes, data.tasks, data.commitments, data.people, data.spaces, weeks, today, tz, data.profile?.week_start]);
  if (!m) return <p className="text-base muted">Loading…</p>;
  const total = m.weekly.reduce((s, w) => s + w.done, 0);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-base">
        <span className="muted">Over the last</span>
        <Select aria-label="Weeks" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
          <option value={4}>4 weeks</option><option value={12}>12 weeks</option><option value={52}>52 weeks</option>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <button type="button" className="text-left rounded-xl" onClick={() => setOpen({ title: "Tasks done", kind: "task", ids: m.weekly.flatMap((w) => w.ids) })}><Stat label="Tasks done" value={total} /></button>
        <Stat label="Per week" value={(total / weeks).toFixed(1)} />
        <button type="button" className="text-left rounded-xl" onClick={() => setOpen({ title: "My promises closed", kind: "commitment", ids: m.keptRate.ids })}>
          <Stat label="My promises kept" value={m.keptRate.rate == null ? "—" : `${m.keptRate.rate}%`} tone={m.keptRate.rate == null ? undefined : m.keptRate.rate >= 85 ? "green" : m.keptRate.rate >= 70 ? "amber" : "red"} />
        </button>
        <button type="button" className="text-left rounded-xl" onClick={() => setOpen({ title: "Overdue now", kind: "task", ids: m.ageing.flatMap((a) => a.ids) })}>
          <Stat label="Overdue now" value={m.ageing.reduce((s, a) => s + a.ids.length, 0)} tone={m.ageing.some((a) => a.ids.length) ? "amber" : undefined} />
        </button>
      </div>
      <Card title="Done each week" actions={<span className="text-sm muted">Click a bar to see the tasks</span>}>
        <Chart className="h-52" data={m.weekly} x="week" shortDates unit="count" series={[{ key: "done", name: "Done", as: "bar", colour: "var(--rj-c1)" }]}
          onPick={(week) => { const w = m.weekly.find((x) => x.week === week); if (w) setOpen({ title: `Done in the week of ${formatDate(w.week)}`, kind: "task", ids: w.ids }); }} />
      </Card>
      <div className="grid gap-4 md:grid-cols-3">
        <ListCard title="How overdue" rows={m.ageing.map((a) => ({ name: a.bucket, count: a.ids.length, ids: a.ids }))} kind="task" onOpen={setOpen} />
        <ListCard title="Slips by person" rows={m.slipsByPerson} kind="commitment" onOpen={setOpen} />
        <ListCard title="Slips by project" rows={m.slipsByProject} kind="commitment" onOpen={setOpen} />
      </div>
      {open ? <Rows {...open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function ListCard({ title, rows, kind, onOpen }: { title: string; rows: { name: string; count: number; ids: string[] }[]; kind: "task" | "commitment"; onOpen: (o: { title: string; kind: "task" | "commitment"; ids: string[] }) => void }) {
  return (
    <Card title={title}>
      {rows.length ? (
        <ul className="space-y-1 text-base">
          {rows.slice(0, 10).map((r) => (
            <li key={r.name}>
              <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2 disabled:opacity-60" disabled={!r.ids.length} onClick={() => onOpen({ title: `${title}: ${r.name}`, kind, ids: r.ids })}>
                <span className="min-w-0 flex-1 break-words">{r.name}</span>
                <span className="tabular-nums muted">{r.count}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-base muted">None.</p>}
    </Card>
  );
}
