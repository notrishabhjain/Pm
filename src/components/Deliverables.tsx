"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { personName, spaceName, tzOf } from "@/lib/data/select";
import { deliverableProgress } from "@/lib/health";
import { compareRank, rankBetween } from "@/lib/rank";
import { dueToIso, fmtDay, formatDate, todayIn, toZoned } from "@/lib/dates";
import { PRIORITIES, type Deliverable, type DeliverableReview, type DeliverableStatus } from "@/lib/types";
import { useUi } from "./shell/ui-state";
import { TaskLine } from "./task/TaskRow";
import { Attachments } from "./Attachments";
import { Badge, Button, cx, Empty, Field, Icon, IconButton, Input, Modal, PriorityBadge, Select, Textarea } from "./ui";

const DELIVERABLE_STATUS: Record<DeliverableStatus, string> = {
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
          <table className="sheet-table min-w-[720px] text-base">
            <thead><tr className="border-b line text-left text-sm muted"><th className="px-3 py-2">Deliverable</th>{!spaceId ? <th>Project</th> : null}<th>Status</th><th>Due</th><th>Owner</th><th>Progress</th><th /></tr></thead>
            <tbody>
              {rows.map((d) => {
                const tasks = data.tasks.filter((t) => t.deliverable_id === d.id);
                const pct = deliverableProgress(d, tasks);
                const late = d.due_at && toZoned(d.due_at, tz).date < today && !["delivered", "accepted", "dropped"].includes(d.status);
                return (
                  <tr key={d.id} className="border-b line">
                    <td className="px-3 py-2">
                      <button type="button" className="text-left font-semibold hover:underline min-h-11 underline-offset-4" onClick={() => setEditing(d.id)}>{d.name}</button>
                      <div className="text-sm muted">{d.type}{d.version > 1 ? ` · v${d.version}` : ""}</div>
                    </td>
                    {!spaceId ? <td className="text-sm">{spaceName(data, d.space_id)}</td> : null}
                    <td>
                      <Select aria-label="Status" className="py-1 text-sm" value={d.status} onChange={(e) => apply([{ op: "update", entity: "deliverable", id: d.id, fields: { status: e.target.value } }], { label: `${d.name}: ${DELIVERABLE_STATUS[e.target.value as DeliverableStatus]}` })}>
                        {Object.entries(DELIVERABLE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </Select>
                    </td>
                    <td className={cx("text-sm", late && "font-semibold text-bad")}>{d.due_at ? formatDate(toZoned(d.due_at, tz).date) : "—"}</td>
                    <td className="text-sm">{personName(data, d.owner_person_id) || "Me"}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 rounded-sm bg-surface-2"><div className="h-1.5 rounded-sm bg-brand" style={{ width: `${pct}%` }} /></div>
                        <span className="text-sm muted">{pct}%</span>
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
      <Button size="sm" onClick={() => openAi({ action: "deliverable_criteria", focus: { entity: "deliverable", id: d.id } })}><Icon name="sparkles" /> Draft acceptance criteria</Button>
      <Button size="sm" onClick={() => openAi({ action: "deliverable_coverage", focus: { entity: "deliverable", id: d.id } })}><Icon name="sparkles" /> Do the tasks cover it?</Button>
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
      <h3 className="mb-1 mt-4 text-base font-bold tracking-tight">Linked tasks ({tasks.length})</h3>
      {tasks.length ? tasks.map((t) => <TaskLine key={t.id} t={t} showSpace={false} />) : <p className="text-sm muted">Set a task&apos;s Deliverable field to link it here.</p>}
      <SignOff d={d} />
      <Versions d={d} />
      <div className="mt-4"><Attachments entityType="deliverable" entityId={d.id} /></div>
      {d.delivered_at || d.accepted_at ? (
        <p className="mt-3 text-sm muted">{d.delivered_at ? `Delivered ${formatDate(toZoned(d.delivered_at, tz).date)}. ` : ""}{d.accepted_at ? `Accepted ${formatDate(toZoned(d.accepted_at, tz).date)}.` : ""}</p>
      ) : null}
    </Modal>
  );
}

const REVIEW_LABEL: Record<DeliverableReview["status"], string> = { pending: "Waiting", approved: "Approved", changes: "Changes asked" };

/**
 * FR-DLV-6: who must sign off. A review-by date makes an owed commitment
 * (kept when they decide). When everyone has approved, offer Accepted.
 */
function SignOff({ d }: { d: Deliverable }) {
  const { data, apply } = useStore();
  const reviews = data.deliverableReviews.filter((r) => r.deliverable_id === d.id && !r.deleted_at);
  const [person, setPerson] = useState("");
  const [by, setBy] = useState("");
  const allApproved = reviews.length > 0 && reviews.every((r) => r.status === "approved");
  const save = (r: DeliverableReview, fields: Record<string, unknown>, label?: string) => apply([{ op: "update", entity: "deliverable_review", id: r.id, fields }], label ? { label } : { quiet: true });
  const add = async () => {
    if (!person) return;
    if (await apply([{ op: "create", entity: "deliverable_review", fields: { deliverable_id: d.id, person_id: person, review_by: by || null } }], { label: "Reviewer added" })) { setPerson(""); setBy(""); }
  };
  const taken = new Set(reviews.map((r) => r.person_id));
  return (
    <div className="mt-4">
      <h3 className="mb-1 text-base font-bold tracking-tight">Sign-off ({reviews.filter((r) => r.status === "approved").length}/{reviews.length})</h3>
      {reviews.length ? (
        <table className="sheet-table text-base">
          <tbody>
            {reviews.map((r) => (
              <tr key={r.id} className="border-b line">
                <td className="py-1 pr-2">{personName(data, r.person_id)}</td>
                <td className="pr-2">
                  <Select aria-label="Decision" className="py-1 text-sm" value={r.status} onChange={(e) => save(r, { status: e.target.value }, `${personName(data, r.person_id)}: ${REVIEW_LABEL[e.target.value as DeliverableReview["status"]]}`)}>
                    {Object.entries(REVIEW_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </td>
                <td className="pr-2"><Input type="date" aria-label="Review by" className="py-1 text-sm" value={r.review_by ?? ""} onChange={(e) => save(r, { review_by: e.target.value || null })} /></td>
                <td className="w-full pr-2"><Input aria-label="Note" className="py-1 text-sm" placeholder="Note" defaultValue={r.note ?? ""} onBlur={(e) => e.target.value !== (r.note ?? "") && save(r, { note: e.target.value || null })} /></td>
                <td className="whitespace-nowrap text-sm muted">{r.decided_on ? `on ${formatDate(r.decided_on)}` : ""}</td>
                <td><IconButton icon="x" label="Remove reviewer" onClick={() => apply([{ op: "delete", entity: "deliverable_review", id: r.id }], { label: "Reviewer removed" })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-sm muted">Add the people who must approve this. Giving a date adds a promise they owe you.</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Select aria-label="Reviewer" value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Add reviewer…</option>
          {data.people.filter((p) => !taken.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Input type="date" aria-label="Review by" value={by} onChange={(e) => setBy(e.target.value)} className="w-40" />
        <Button size="sm" onClick={add} disabled={!person}>Add</Button>
      </div>
      {allApproved && d.status !== "accepted" ? (
        <div className="mt-2 flex items-center gap-2 rounded-md bg-ok-soft px-3 py-2 text-base">
          <span>Everyone has approved.</span>
          <Button size="sm" tone="primary" onClick={() => apply([{ op: "update", entity: "deliverable", id: d.id, fields: { status: "accepted" } }], { label: `${d.name}: Accepted` })}>Mark accepted</Button>
        </div>
      ) : null}
      {reviews.some((r) => r.status === "changes") && d.status !== "rework" ? (
        <div className="mt-2 flex items-center gap-2 text-base text-warn">
          <span>Changes were asked for.</span>
          <Button size="sm" onClick={() => apply([{ op: "update", entity: "deliverable", id: d.id, fields: { status: "rework" } }], { label: `${d.name}: Rework` })}>Mark rework</Button>
        </div>
      ) : null}
    </div>
  );
}

/** FR-DLV-7: the version log, newest first. */
function Versions({ d }: { d: Deliverable }) {
  const { data, apply } = useStore();
  const versions = data.deliverableVersions.filter((v) => v.deliverable_id === d.id && !v.deleted_at).sort((a, b) => b.version - a.version);
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");
  const next = versions.length ? versions[0].version + 1 : Math.max(1, d.version);
  const add = async () => {
    if (await apply([{ op: "create", entity: "deliverable_version", fields: { deliverable_id: d.id, version: next, note: note.trim() || null, link: link.trim() || null } }], { label: `v${next} logged` })) { setNote(""); setLink(""); }
  };
  return (
    <div className="mt-4">
      <h3 className="mb-1 text-base font-bold tracking-tight">Versions</h3>
      {versions.length ? (
        <ul className="space-y-1 text-base">
          {versions.map((v) => (
            <li key={v.id} className="flex items-baseline gap-2">
              <Badge>v{v.version}</Badge>
              <span className="min-w-0 flex-1 break-words">{v.note ?? ""}</span>
              {v.link ? <a href={v.link} target="_blank" rel="noreferrer noopener" className="text-sm text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">Open</a> : null}
              <span className="text-sm muted">{fmtDay(v.created_at)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Input className="min-w-0 flex-1" placeholder={`What changed in v${next}`} value={note} onChange={(e) => setNote(e.target.value)} />
        <Input className="w-56" type="url" placeholder="Link (optional)" value={link} onChange={(e) => setLink(e.target.value)} />
        <Button size="sm" onClick={add} disabled={!note.trim() && !link.trim()}>Log v{next}</Button>
      </div>
    </div>
  );
}
