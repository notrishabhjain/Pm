"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { personName, spaceName, tzOf } from "@/lib/data/select";
import { deliverableProgress } from "@/lib/health";
import { compareRank, rankBetween } from "@/lib/rank";
import { dueToIso, formatDate, todayIn, toZoned } from "@/lib/dates";
import { PRIORITIES, type Deliverable, type DeliverableStatus } from "@/lib/types";
import { useUi } from "./shell/ui-state";
import { TaskLine } from "./task/TaskRow";
import { Button, cx, Empty, Field, Input, Modal, PriorityBadge, Select, Textarea } from "./ui";

export const DELIVERABLE_STATUS: Record<DeliverableStatus, string> = {
  not_started: "Not started", in_progress: "In progress", in_review: "In review", delivered: "Delivered", accepted: "Accepted", rework: "Rework", dropped: "Dropped",
};
const TYPES: Deliverable["type"][] = ["document", "release", "decision", "report", "milestone", "other"];

/** Deliverables (FR-DEL-1..6): what each project must hand over, its sign-off and progress from linked tasks. */
export function Deliverables({ spaceId, list }: { spaceId?: string; list?: Deliverable[] }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const rows = (list ?? data.deliverables.filter((d) => !spaceId || d.space_id === spaceId)).slice().sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999") || compareRank(a, b));

  const add = async () => {
    if (!name.trim() || !spaceId) return;
    const last = data.deliverables.filter((d) => d.space_id === spaceId).sort(compareRank).at(-1);
    await apply([{ op: "create", entity: "deliverable", fields: { space_id: spaceId, name: name.trim(), rank: rankBetween(last?.rank, null) } }], { label: "Deliverable added" });
    setName("");
  };

  return (
    <div>
      {spaceId ? (
        <div className="mb-3 flex gap-2">
          <Input placeholder="New deliverable" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <Button tone="primary" onClick={add}>Add</Button>
        </div>
      ) : null}
      {rows.length ? (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b line text-left text-xs muted"><th className="px-3 py-2">Deliverable</th>{!spaceId ? <th>Project</th> : null}<th>Status</th><th>Due</th><th>Owner</th><th>Progress</th><th /></tr></thead>
            <tbody>
              {rows.map((d) => {
                const tasks = data.tasks.filter((t) => t.deliverable_id === d.id);
                const pct = deliverableProgress(d, tasks);
                const late = d.due_at && toZoned(d.due_at, tz).date < today && !["delivered", "accepted", "dropped"].includes(d.status);
                return (
                  <tr key={d.id} className="border-b line">
                    <td className="px-3 py-2">
                      <button type="button" className="text-left font-medium hover:underline" onClick={() => setEditing(d.id)}>{d.name}</button>
                      <div className="text-xs muted">{d.type}{d.version > 1 ? ` · v${d.version}` : ""}</div>
                    </td>
                    {!spaceId ? <td className="text-xs">{spaceName(data, d.space_id)}</td> : null}
                    <td>
                      <Select aria-label="Status" className="py-0.5 text-xs" value={d.status} onChange={(e) => apply([{ op: "update", entity: "deliverable", id: d.id, fields: { status: e.target.value } }], { label: `${d.name}: ${DELIVERABLE_STATUS[e.target.value as DeliverableStatus]}` })}>
                        {Object.entries(DELIVERABLE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </Select>
                    </td>
                    <td className={cx("text-xs", late && "font-medium text-red-600")}>{d.due_at ? formatDate(toZoned(d.due_at, tz).date) : "—"}</td>
                    <td className="text-xs">{personName(data, d.owner_person_id) || "Me"}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 rounded bg-black/10"><div className="h-1.5 rounded bg-brand-500" style={{ width: `${pct}%` }} /></div>
                        <span className="text-xs muted">{pct}%</span>
                      </div>
                    </td>
                    <td className="pr-2"><PriorityBadge p={d.priority} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <Empty>No deliverables{spaceId ? " yet" : " due"}.</Empty>}
      {editing ? <DeliverableEditor id={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function DeliverableEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const d = data.deliverables.find((x) => x.id === id);
  if (!d) return null;
  const save = (fields: Record<string, unknown>) => apply([{ op: "update", entity: "deliverable", id: d.id, fields }], { quiet: true });
  const tasks = data.tasks.filter((t) => t.deliverable_id === d.id && !t.deleted_at);
  const phases = data.phases.filter((p) => p.space_id === d.space_id);
  return (
    <Modal open wide onClose={onClose} title={d.name} footer={<>
      <Button size="sm" onClick={() => openAi({ action: "deliverable_criteria", focus: { entity: "deliverable", id: d.id } })}>✨ Draft acceptance criteria</Button>
      <Button size="sm" onClick={() => openAi({ action: "deliverable_coverage", focus: { entity: "deliverable", id: d.id } })}>✨ Do the tasks cover it?</Button>
      <span className="flex-1" />
      <Button tone="danger" size="sm" onClick={async () => { await apply([{ op: "delete", entity: "deliverable", id: d.id }], { label: "Deliverable moved to Trash" }); onClose(); }}>Delete</Button>
      <Button onClick={onClose}>Done</Button>
    </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><Input defaultValue={d.name} onBlur={(e) => e.target.value.trim() && e.target.value !== d.name && save({ name: e.target.value.trim() })} /></Field>
        <Field label="Type"><Select className="w-full" value={d.type} onChange={(e) => save({ type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        <Field label="Priority"><Select className="w-full" value={d.priority} onChange={(e) => save({ priority: e.target.value })}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <Field label="Start"><Input type="date" value={d.start_on ?? ""} onChange={(e) => save({ start_on: e.target.value || null })} /></Field>
        <Field label="Due"><Input type="date" value={d.due_at ? toZoned(d.due_at, tz).date : ""} onChange={(e) => save({ due_at: e.target.value ? dueToIso(e.target.value, null, tz).due_at : null })} /></Field>
        <Field label="Owner"><Select className="w-full" value={d.owner_person_id ?? ""} onChange={(e) => save({ owner_person_id: e.target.value || null })}><option value="">Me</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        {phases.length ? <Field label="Phase"><Select className="w-full" value={d.phase_id ?? ""} onChange={(e) => save({ phase_id: e.target.value || null })}><option value="">—</option>{phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field> : null}
        <Field label="Reviewers / approvers"><Input defaultValue={d.reviewers ?? ""} onBlur={(e) => e.target.value !== (d.reviewers ?? "") && save({ reviewers: e.target.value || null })} /></Field>
        <Field label="Link"><Input type="url" defaultValue={d.link ?? ""} onBlur={(e) => e.target.value !== (d.link ?? "") && save({ link: e.target.value || null })} placeholder="https://" /></Field>
        <Field label="Progress override (%)" hint="Leave empty to use linked tasks"><Input type="number" min={0} max={100} defaultValue={d.progress_override ?? ""} onBlur={(e) => save({ progress_override: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
        <Field label="Acceptance criteria" className="col-span-2"><Textarea rows={5} defaultValue={d.acceptance ?? ""} key={`a${d.acceptance}`} onBlur={(e) => e.target.value !== (d.acceptance ?? "") && save({ acceptance: e.target.value || null })} /></Field>
        <Field label="Notes" className="col-span-2"><Textarea rows={3} defaultValue={d.notes ?? ""} onBlur={(e) => e.target.value !== (d.notes ?? "") && save({ notes: e.target.value || null })} /></Field>
      </div>
      <h3 className="mb-1 mt-4 text-xs font-semibold uppercase muted">Linked tasks ({tasks.length})</h3>
      {tasks.length ? tasks.map((t) => <TaskLine key={t.id} t={t} showSpace={false} />) : <p className="text-xs muted">Set a task&apos;s Deliverable field to link it here.</p>}
      {d.delivered_at || d.accepted_at ? (
        <p className="mt-3 text-xs muted">{d.delivered_at ? `Delivered ${formatDate(toZoned(d.delivered_at, tz).date)}. ` : ""}{d.accepted_at ? `Accepted ${formatDate(toZoned(d.accepted_at, tz).date)}.` : ""}</p>
      ) : null}
    </Modal>
  );
}
