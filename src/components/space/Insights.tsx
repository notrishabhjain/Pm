"use client";

import { useMemo, useState } from "react";
import { Routines } from "@/components/Routines";
import { ApplyTemplate, CustomFieldsEditor } from "@/components/space/SpaceExtras";
import Link from "next/link";
import { Chart } from "../Chart";
import { useStore } from "@/lib/data/store";
import { domainOf, isOpenTask, isTaskOverdue, personName, statusesOf, tzOf } from "@/lib/data/select";
import { suggestHealth, deliverableProgress } from "@/lib/health";
import { addDays, formatDate, todayIn, toZoned } from "@/lib/dates";
import { cumulativeFlow, cycleTimes, percentile, wipAge, weeklyThroughput } from "@/lib/metrics";
import { DEFAULT_WORKFLOWS, METHODOLOGY_HELP, METHODOLOGY_LABEL } from "@/lib/methodology";
import { CATEGORIES, CATEGORY_LABEL, type Category, type Methodology, type Space } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { HUES, hueOf } from "@/lib/hues";
import { Badge, Button, Card, Check, Chip, Empty, Field, HEALTH_WORD, HealthDot, Icon, IconButton, Input, Select, SpaceDot, Stat, Textarea } from "../ui";

/** A project's front page: goal, health with reasons, what is due, what is risky. */
export function Overview({ space }: { space: Space }) {
  const { data } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const tasks = data.tasks.filter((t) => t.space_id === space.id && !t.deleted_at);
  const open = tasks.filter(isOpenTask);
  const dels = data.deliverables.filter((d) => d.space_id === space.id);
  const sug = suggestHealth({ deliverables: dels, risks: data.raid.filter((r) => r.space_id === space.id), commitments: data.commitments.filter((c) => c.space_id === space.id) }, tz);
  const nextDels = dels.filter((d) => !["delivered", "accepted", "dropped"].includes(d.status)).sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999")).slice(0, 5);
  const risks = data.raid.filter((r) => r.space_id === space.id && r.kind === "risk" && ["open", "mitigating"].includes(r.status)).sort((a, b) => b.score - a.score).slice(0, 5);
  const sprint = data.sprints.find((s) => s.space_id === space.id && s.status === "active");
  const lastUpdate = data.updates.filter((u) => u.space_id === space.id).sort((a, b) => b.week_of.localeCompare(a.week_of))[0];
  const doneWeek = tasks.filter((t) => t.done_at && toZoned(t.done_at, tz).date >= addDays(today, -7)).length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Open" value={open.length} />
        <Stat label="Overdue" value={open.filter((t) => isTaskOverdue(t, tz)).length} tone={open.some((t) => isTaskOverdue(t, tz)) ? "red" : undefined} />
        <Stat label="Waiting" value={open.filter((t) => t.category === "waiting").length} tone="amber" />
        <Stat label="Done (7 days)" value={doneWeek} tone="green" />
        <Stat label="Deliverables open" value={nextDels.length} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Goal and health" actions={<Button size="sm" onClick={() => openAi({ action: "standup_digest", spaceId: space.id })}><Icon name="sparkles" /> Stand-up digest</Button>}>
          <p className="mb-2 text-base">{space.goal || <span className="muted">No goal written yet (Settings tab).</span>}</p>
          <p className="text-base">Your rating: <HealthDot h={space.health} /> {HEALTH_WORD[space.health]}. Suggested: <HealthDot h={sug.health} /> {HEALTH_WORD[sug.health]}.</p>
          {sug.reasons.length ? <ul className="mt-1 list-disc pl-5 text-sm muted">{sug.reasons.slice(0, 5).map((r) => <li key={r}>{r}</li>)}</ul> : null}
          <p className="mt-2 text-sm muted">{METHODOLOGY_LABEL[space.methodology]}{space.target_date ? ` · target ${formatDate(space.target_date)}` : ""}{space.tm_sync ? " · syncs with TaskMind" : ""}</p>
          {lastUpdate ? <p className="mt-2 text-sm">Last update (week of {formatDate(lastUpdate.week_of)}): {lastUpdate.summary}</p> : null}
        </Card>
        {sprint ? (
          <Card title={`${sprint.name} (active)`}>
            <p className="text-base">{sprint.goal}</p>
            <p className="text-sm muted">{formatDate(sprint.start_on)} – {formatDate(sprint.end_on)}</p>
            {(() => {
              const items = tasks.filter((t) => t.sprint_id === sprint.id);
              const pts = (xs: typeof items) => xs.reduce((s, t) => s + (t.story_points ?? 0), 0);
              const done = items.filter((t) => t.category === "done");
              return <p className="mt-2 text-base">{done.length}/{items.length} items · {pts(done)}/{pts(items)} points</p>;
            })()}
          </Card>
        ) : null}
        <Card title="Next deliverables">
          {nextDels.length ? (
            <ul className="space-y-1 text-base">
              {nextDels.map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-words">{d.name}</span>
                  <span className="text-sm muted">{deliverableProgress(d, data.tasks.filter((t) => t.deliverable_id === d.id))}%</span>
                  <span className="text-sm muted">{d.due_at ? formatDate(toZoned(d.due_at, tz).date) : "—"}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>Nothing to deliver.</Empty>}
        </Card>
        <Card title="Top risks">
          {risks.length ? (
            <ul className="space-y-1 text-base">{risks.map((r) => <li key={r.id} className="flex gap-2"><Badge>{r.score}</Badge><span className="break-words">{r.title}</span></li>)}</ul>
          ) : <Empty>No open risks.</Empty>}
        </Card>
      </div>
    </div>
  );
}

/** Flow and sprint metrics (FR-MTH-7..8). */
export function Metrics({ space }: { space: Space }) {
  const { data } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const tasks = useMemo(() => data.tasks.filter((t) => t.space_id === space.id && !t.deleted_at), [data.tasks, space.id]);
  const cycles = cycleTimes(tasks).filter((c) => c.doneOn >= addDays(today, -90));
  const thr = weeklyThroughput(tasks, 12, today, data.profile?.week_start ?? 1, tz);
  const cfd = cumulativeFlow(tasks, addDays(today, -30), today, tz);
  const ages = wipAge(tasks).slice(0, 10);
  const c = cycles.map((x) => x.cycleDays);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Cycle time p50 (90d)" value={c.length ? `${percentile(c, 50).toFixed(1)}d` : "—"} />
        <Stat label="Cycle time p85" value={c.length ? `${percentile(c, 85).toFixed(1)}d` : "—"} />
        <Stat label="Done (90d)" value={cycles.length} />
        <Stat label="Avg per week" value={(thr.reduce((s, x) => s + x.done, 0) / Math.max(1, thr.length)).toFixed(1)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Throughput (items done per week)">
          <Chart data={thr} x="week" shortDates unit="count" series={[{ key: "done", name: "Done", as: "bar", colour: "var(--rj-c1)" }]} />
        </Card>
        <Card title="Cumulative flow (30 days)">
          <Chart data={cfd} x="day" shortDates legend series={[
            { key: "done", name: "Done", as: "area", colour: "var(--rj-c4)" },
            { key: "waiting", name: "Waiting", as: "area", colour: "var(--rj-c2)" },
            { key: "doing", name: "Doing", as: "area", colour: "var(--rj-c3)" },
            { key: "todo", name: "To do", as: "area", colour: "var(--rj-line-strong)" },
          ]} />
        </Card>
        <Card title="Oldest work in progress">
          {ages.length ? <ul className="space-y-1 text-base">{ages.map((a) => <li key={a.id} className="flex gap-2"><Badge className={a.days > 14 ? "bg-bad-soft text-bad" : ""}>{a.days}d</Badge><span className="break-words">{a.title}</span></li>)}</ul> : <Empty>Nothing in progress.</Empty>}
        </Card>
        <Card title="Cycle time by item (90 days)">
          {cycles.length ? (
            <Chart data={cycles.slice(-30)} x="doneOn" shortDates unit="days" titleKey="title" series={[{ key: "cycleDays", name: "Cycle days", as: "bar", colour: "var(--rj-c1)" }]} />
          ) : <Empty>Finish some items to see cycle times.</Empty>}
        </Card>
      </div>
    </div>
  );
}

/** A project's people and their roles (FR-PPL-2). */
export function SpacePeople({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const [pid, setPid] = useState("");
  const rows = data.projectPeople.filter((pp) => pp.space_id === space.id);
  return (
    <div>
      <div className="mb-3 flex gap-2">
        <Select value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Person">
          <option value="">Add a person…</option>
          {data.people.filter((p) => !rows.some((r) => r.person_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Button tone="primary" disabled={!pid} onClick={async () => { await apply([{ op: "create", entity: "project_person", fields: { space_id: space.id, person_id: pid, role: "contributor" } }], { label: "Added" }); setPid(""); }}>Add</Button>
        <Link href="/people" className="self-center text-sm text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">Manage people</Link>
      </div>
      {rows.length ? (
        <ul className="panel divide-y line">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-base">
              <Link href={`/people/${r.person_id}`} className="min-w-[10rem] flex-1 break-words font-semibold hover:underline inline-flex min-h-11 items-center underline-offset-4">{personName(data, r.person_id)}</Link>
              <Select aria-label="Role" className="py-1 text-sm" value={r.role} onChange={(e) => apply([{ op: "update", entity: "project_person", id: r.id, fields: { role: e.target.value } }])}>
                {["sponsor", "approver", "contributor", "informed"].map((x) => <option key={x}>{x}</option>)}
              </Select>
              <label className="flex items-center gap-1 text-sm muted">Check in every
                <Input type="number" min={0} className="w-16 py-1" defaultValue={r.cadence_days ?? ""} onBlur={(e) => apply([{ op: "update", entity: "project_person", id: r.id, fields: { cadence_days: e.target.value ? Number(e.target.value) : null } }], { quiet: true })} />days
              </label>
              <IconButton icon="x" label="Remove" onClick={() => apply([{ op: "delete", entity: "project_person", id: r.id }], { label: "Removed" })} />
            </li>
          ))}
        </ul>
      ) : <Empty>No people on this project yet.</Empty>}
    </div>
  );
}

/** Space settings and the workflow editor (FR-SPC-2..5, FR-MTH-2). */
export function SpaceSettings({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const statuses = statusesOf(data, space.id);
  const save = (fields: Record<string, unknown>, label = "Saved") => apply([{ op: "update", entity: "space", id: space.id, fields }], { label });
  const [newStatus, setNewStatus] = useState("");
  const [newCat, setNewCat] = useState<Category>("doing");
  const move = (i: number, d: -1 | 1) => {
    const a = statuses[i], b = statuses[i + d];
    if (!a || !b) return;
    void apply([{ op: "update", entity: "status", id: a.id, fields: { position: b.position } }, { op: "update", entity: "status", id: b.id, fields: { position: a.position } }], { quiet: true });
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="About">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" className="col-span-2"><Input defaultValue={space.name} onBlur={(e) => e.target.value.trim() && e.target.value !== space.name && save({ name: e.target.value.trim() })} /></Field>
          <Field label="Goal" className="col-span-2"><Textarea rows={2} defaultValue={space.goal ?? ""} onBlur={(e) => e.target.value !== (space.goal ?? "") && save({ goal: e.target.value || null })} /></Field>
          <Field label="Kind"><Select className="w-full" value={space.kind} onChange={(e) => save({ kind: e.target.value })}><option value="project">Project</option><option value="personal">Area</option></Select></Field>
          <Field label="Belongs to"><Select className="w-full" value={domainOf(space)} onChange={(e) => save({ domain: e.target.value }, "Moved")}><option value="work">Work</option><option value="personal">Personal</option></Select></Field>
          <Field label="Way of working" hint={METHODOLOGY_HELP[space.methodology]}>
            <Select className="w-full" value={space.methodology} onChange={(e) => save({ methodology: e.target.value as Methodology }, "Way of working changed")}>
              {(Object.keys(METHODOLOGY_LABEL) as Methodology[]).map((m) => <option key={m} value={m}>{METHODOLOGY_LABEL[m]}</option>)}
            </Select>
          </Field>
          <Field label="Start"><Input type="date" value={space.start_date ?? ""} onChange={(e) => save({ start_date: e.target.value || null })} /></Field>
          <Field label="Target"><Input type="date" value={space.target_date ?? ""} onChange={(e) => save({ target_date: e.target.value || null })} /></Field>
          <fieldset className="col-span-2">
            <legend className="mb-2 text-sm font-semibold">Colour</legend>
            <div className="flex flex-wrap gap-2">
              {HUES.map((h) => <Chip key={h.id} active={hueOf(space.colour) === h.id} onClick={() => save({ colour: h.hex }, "Colour changed")}><SpaceDot colour={h.hex} className="size-4" />{h.name}</Chip>)}
            </div>
          </fieldset>
          <div className="col-span-2 space-y-2">
            <Check label="Sync this space's tasks with TaskMind" checked={space.tm_sync} onChange={(v) => save({ tm_sync: v })} />
            <Check label="Never send this space to AI" checked={space.never_send_ai} onChange={(v) => save({ never_send_ai: v })} />
          </div>
          <div className="col-span-2 flex gap-2 border-t line pt-3">
            {space.archived_at
              ? <Button onClick={() => save({ archived_at: null }, "Unarchived")}>Unarchive</Button>
              : <Button onClick={() => save({ archived_at: new Date().toISOString() }, "Archived")}>Archive</Button>}
            <Button tone="danger" onClick={() => { if (confirm(`Move ${space.name} and everything in it to Trash?`)) void apply([{ op: "delete", entity: "space", id: space.id }], { label: "Space moved to Trash" }); }}>Delete space</Button>
          </div>
        </div>
      </Card>
      <Card title="Workflow" actions={<span className="text-sm muted">Each status belongs to a category</span>}>
        <ul className="space-y-1">
          {statuses.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 text-base">
              <div className="flex flex-col">
                <IconButton icon="chevron-up" label="Move up" onClick={() => move(i, -1)} />
                <IconButton icon="chevron-down" label="Move down" onClick={() => move(i, 1)} />
              </div>
              <Input className="flex-1 py-1" defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && apply([{ op: "update", entity: "status", id: s.id, fields: { name: e.target.value.trim() } }], { quiet: true })} aria-label="Status name" />
              <Select aria-label="Category" className="py-1 text-sm" value={s.category} onChange={(e) => apply([{ op: "update", entity: "status", id: s.id, fields: { category: e.target.value } }])}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </Select>
              <Input type="number" min={0} className="w-16 py-1" placeholder="WIP" aria-label="WIP limit" defaultValue={s.wip_limit ?? ""}
                onBlur={(e) => apply([{ op: "update", entity: "status", id: s.id, fields: { wip_limit: e.target.value ? Number(e.target.value) : null } }], { quiet: true })} />
              <IconButton icon="x" label={`Delete ${s.name}`} onClick={() => {
                const used = data.tasks.some((t) => t.status_id === s.id && !t.deleted_at);
                if (used) { alert("Move the tasks out of this status first."); return; }
                void apply([{ op: "delete", entity: "status", id: s.id }], { label: "Status removed" });
              }} />
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2">
          <Input placeholder="New status" value={newStatus} onChange={(e) => setNewStatus(e.target.value)} />
          <Select value={newCat} onChange={(e) => setNewCat(e.target.value as Category)}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</Select>
          <Button onClick={async () => {
            if (!newStatus.trim()) return;
            await apply([{ op: "create", entity: "status", fields: { space_id: space.id, name: newStatus.trim(), category: newCat, position: (statuses.at(-1)?.position ?? 0) + 1 } }], { label: "Status added" });
            setNewStatus("");
          }}>Add</Button>
        </div>
        <p className="mt-2 text-sm muted">Default for {METHODOLOGY_LABEL[space.methodology]}: {DEFAULT_WORKFLOWS[space.methodology].map((w) => w.name).join(" → ")}</p>
      </Card>
      <CustomFieldsEditor space={space} />
      <Routines spaceId={space.id} />
      <ApplyTemplate space={space} />
    </div>
  );
}
