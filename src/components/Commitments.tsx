"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { personName, spaceName, tzOf } from "@/lib/data/select";
import { dueToIso, fmtDay, formatDate, todayIn, toZoned } from "@/lib/dates";
import { PRIORITIES, type Commitment, type CommitmentChange, type CommitmentStatus } from "@/lib/types";
import { useUi } from "./shell/ui-state";
import { nudgeDraft, type NudgeTone } from "@/lib/templates";
import { Attachments } from "./Attachments";
import { Badge, Button, cx, Empty, Field, Input, Menu, Modal, PriorityBadge, Select, Tabs, Textarea } from "./ui";

export const COMMITMENT_STATUS: Record<CommitmentStatus, string> = {
  open: "Open", at_risk: "At risk", kept: "Kept", broken: "Broken", renegotiated: "Renegotiated", cancelled: "Cancelled",
};
const OPEN: CommitmentStatus[] = ["open", "at_risk", "renegotiated"];

/** The commitments ledger (FR-COM-1..8): promises both ways, with every date change kept. */
export function Commitments({ spaceId, personId, focusId }: { spaceId?: string; personId?: string; focusId?: string | null }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [dir, setDir] = useState<"owe" | "owed">("owe");
  const [showClosed, setShowClosed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [reneg, setReneg] = useState<Commitment | null>(null);
  const [open, setOpen] = useState<string | null>(focusId ?? null);
  useEffect(() => {
    if (!focusId) return;
    setOpen(focusId);
    const c = data.commitments.find((x) => x.id === focusId);
    if (c) setDir(c.direction);
  }, [focusId, data.commitments]);

  const all = data.commitments.filter((c) => (!spaceId || c.space_id === spaceId) && (!personId || c.person_id === personId));
  const rows = all.filter((c) => c.direction === dir && (showClosed || OPEN.includes(c.status)))
    .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  const waitingTasks = dir === "owed" ? data.tasks.filter((t) => t.category === "waiting" && t.waiting_person_id && !t.deleted_at && (!spaceId || t.space_id === spaceId) && (!personId || t.waiting_person_id === personId)
    && !data.links.some((l) => (l.from_id === t.id || l.to_id === t.id) && data.commitments.some((c) => c.id === l.from_id || c.id === l.to_id))) : [];

  const setStatus = (c: Commitment, status: CommitmentStatus) => apply([{ op: "update", entity: "commitment", id: c.id, fields: { status } }], { label: `${COMMITMENT_STATUS[status]}: ${c.what}` });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs label="Direction" value={dir} onChange={setDir} tabs={[
          { id: "owe", label: `I owe (${all.filter((c) => c.direction === "owe" && OPEN.includes(c.status)).length})` },
          { id: "owed", label: `Owed to me (${all.filter((c) => c.direction === "owed" && OPEN.includes(c.status)).length})` },
        ]} />
        <div className="mb-4 flex flex-wrap gap-2">
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed</label>
          <Button size="sm" onClick={() => openAi({ action: "commitments_slip_risk" })}>✨ Spot slips</Button>
          <Button size="sm" onClick={() => openAi({ action: "commitments_extract", title: "Find promises in text" })}>✨ Find promises in text</Button>
          <Button size="sm" tone="primary" onClick={() => setAdding(true)}>New</Button>
        </div>
      </div>
      {rows.length ? (
        <ul className="panel divide-y line">
          {rows.map((c) => {
            const late = c.due_at && toZoned(c.due_at, tz).date < today && OPEN.includes(c.status);
            return (
              <li key={c.id} className="px-3 py-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === c.id ? null : c.id)}>
                    <span className="block font-medium"><span aria-hidden className="mr-1.5">🤝</span>{c.what}</span>
                    <span className="mt-0.5 block text-xs muted">{dir === "owe" ? "I owe" : "Owed to me"} {dir === "owe" ? "to" : "from"} {personName(data, c.person_id) || "—"}{!spaceId ? ` · ${spaceName(data, c.space_id) || "Unfiled"}` : ""}</span>
                  </button>
                  {c.slip_count ? <Badge className={c.slip_count >= 2 ? "bg-red-100 text-red-800" : ""} title="Times the date moved">slipped {c.slip_count}×</Badge> : null}
                  <Badge className={c.status === "at_risk" ? "bg-amber-100 text-amber-800" : ""}>{COMMITMENT_STATUS[c.status]}</Badge>
                  <span className={cx("text-xs", late ? "font-medium text-red-600" : "muted")}>{c.due_at ? formatDate(toZoned(c.due_at, tz).date) : "no date"}</span>
                  <PriorityBadge p={c.priority} />
                  <Menu label="⋯" items={[
                    { label: "Kept", onClick: () => setStatus(c, "kept") },
                    { label: "Broken", onClick: () => setStatus(c, "broken") },
                    { label: "At risk", onClick: () => setStatus(c, "at_risk") },
                    { label: "Renegotiate date…", onClick: () => setReneg(c) },
                    { label: "Cancel", onClick: () => setStatus(c, "cancelled") },
                    ...(c.direction === "owed" ? [{ label: "✨ Draft a nudge", onClick: () => openAi({ action: "commitment_nudge", focus: { entity: "commitment", id: c.id } }) }] : []),
                    ...(!OPEN.includes(c.status) ? [{ label: "Reopen", onClick: () => setStatus(c, "open") }] : []),
                    "sep",
                    { label: "Delete", danger: true, onClick: () => apply([{ op: "delete", entity: "commitment", id: c.id }], { label: "Moved to Trash" }) },
                  ]} />
                </div>
                {open === c.id ? <CommitmentDetail c={c} /> : null}
              </li>
            );
          })}
        </ul>
      ) : <Empty>{dir === "owe" ? "No open promises you made." : "Nobody owes you anything open."}</Empty>}

      {waitingTasks.length ? (
        <div className="mt-4">
          <h3 className="mb-1 text-xs font-semibold uppercase muted">Waiting tasks you could track as promises</h3>
          <ul className="panel divide-y line text-sm">
            {waitingTasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate">{t.title} <span className="text-xs muted">· {personName(data, t.waiting_person_id)}</span></span>
                <Button size="sm" onClick={() => {
                  const id = crypto.randomUUID();
                  void apply([
                    { op: "create", entity: "commitment", id, fields: { direction: "owed", what: t.waiting_reason || t.title, person_id: t.waiting_person_id, space_id: t.space_id, due_at: t.due_at, priority: t.priority, chase_on: t.chase_on, source_type: "link" } },
                    { op: "create", entity: "link", fields: { from_type: "commitment", from_id: id, to_type: "task", to_id: t.id, kind: "delivers" } },
                  ], { label: "Now tracked as a promise" });
                }}>Track as promise</Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {adding ? <NewCommitment dir={dir} spaceId={spaceId} personId={personId} onClose={() => setAdding(false)} /> : null}
      {reneg ? <Renegotiate c={reneg} onClose={() => setReneg(null)} /> : null}
    </div>
  );
}

function CommitmentDetail({ c }: { c: Commitment }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const [changes, setChanges] = useState<CommitmentChange[]>([]);
  useEffect(() => {
    supabase.from("pm_commitment_change").select("*").eq("commitment_id", c.id).order("at", { ascending: false })
      .then(({ data: rows }) => setChanges((rows ?? []) as CommitmentChange[]));
  }, [c.id, c.due_at]);
  const save = (fields: Record<string, unknown>) => apply([{ op: "update", entity: "commitment", id: c.id, fields }], { quiet: true });
  return (
    <div className="mt-2 grid gap-3 rounded-lg bg-black/[0.03] p-3 text-sm sm:grid-cols-2 dark:bg-white/[0.03]">
      <Field label="What"><Input defaultValue={c.what} onBlur={(e) => e.target.value.trim() && e.target.value !== c.what && save({ what: e.target.value.trim() })} /></Field>
      <Field label="Person">
        <Select className="w-full" value={c.person_id ?? ""} onChange={(e) => save({ person_id: e.target.value || null })}>
          <option value="">—</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </Field>
      <Field label="Space">
        <Select className="w-full" value={c.space_id ?? ""} onChange={(e) => save({ space_id: e.target.value || null })}>
          <option value="">None</option>{data.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Field>
      <Field label="Chase on"><Input type="date" value={c.chase_on ?? ""} onChange={(e) => save({ chase_on: e.target.value || null })} /></Field>
      <Field label="Priority"><Select className="w-full" value={c.priority} onChange={(e) => save({ priority: e.target.value })}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
      <Field label="Notes"><Input defaultValue={c.notes ?? ""} onBlur={(e) => e.target.value !== (c.notes ?? "") && save({ notes: e.target.value || null })} /></Field>
      {c.source_quote ? <p className="border-l-2 border-brand-500 pl-2 text-xs italic sm:col-span-2">“{c.source_quote}”</p> : null}
      {c.direction === "owed" && !["kept", "cancelled", "broken"].includes(c.status) ? <Nudge c={c} /> : null}
      <div className="sm:col-span-2"><Attachments entityType="commitment" entityId={c.id} /></div>
      {changes.length ? (
        <div className="sm:col-span-2">
          <h4 className="mb-1 text-xs font-semibold uppercase muted">Date changes</h4>
          <ul className="space-y-1 text-xs">
            {changes.map((x) => (
              <li key={x.id}>
                {fmtDay(x.at)}: {x.old_due ? formatDate(toZoned(x.old_due, tz).date) : "none"} → {x.new_due ? formatDate(toZoned(x.new_due, tz).date) : "none"}
                {x.reason ? ` — ${x.reason}` : ""}{x.requested_by ? ` (asked by ${x.requested_by})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function NewCommitment({ dir, spaceId, personId, onClose }: { dir: "owe" | "owed"; spaceId?: string; personId?: string; onClose: () => void }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const [direction, setDirection] = useState(dir);
  const [what, setWhat] = useState("");
  const [person, setPerson] = useState(personId ?? "");
  const [newPerson, setNewPerson] = useState("");
  const [due, setDue] = useState("");
  const [space, setSpace] = useState(spaceId ?? "");
  const save = async () => {
    const ops = [];
    let pid: string | null = person || null;
    if (!pid && newPerson.trim()) {
      pid = crypto.randomUUID();
      ops.push({ op: "create" as const, entity: "person" as const, id: pid, fields: { name: newPerson.trim() } });
    }
    ops.push({ op: "create" as const, entity: "commitment" as const, fields: { direction, what: what.trim(), person_id: pid, space_id: space || null, due_at: due ? dueToIso(due, null, tz).due_at : null } });
    await apply(ops, { label: "Commitment added" });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="New commitment" footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={save} disabled={!what.trim()}>Add</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Direction" className="col-span-2">
          <Select className="w-full" value={direction} onChange={(e) => setDirection(e.target.value as "owe" | "owed")}>
            <option value="owe">I promised</option><option value="owed">Someone promised me</option>
          </Select>
        </Field>
        <Field label="What" className="col-span-2"><Input value={what} onChange={(e) => setWhat(e.target.value)} /></Field>
        <Field label="Person">
          <Select className="w-full" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">— new or none —</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        {!person ? <Field label="New person's name"><Input value={newPerson} onChange={(e) => setNewPerson(e.target.value)} /></Field> : <span />}
        <Field label="Due"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label="Space">
          <Select className="w-full" value={space} onChange={(e) => setSpace(e.target.value)}>
            <option value="">None</option>{data.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

function Renegotiate({ c, onClose }: { c: Commitment; onClose: () => void }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const [due, setDue] = useState(c.due_at ? toZoned(c.due_at, tz).date : "");
  const [reason, setReason] = useState("");
  const [by, setBy] = useState(c.direction === "owe" ? "me" : personName(data, c.person_id));
  const save = async () => {
    await apply([{ op: "update", entity: "commitment", id: c.id, fields: { due_at: due ? dueToIso(due, null, tz).due_at : null, _reason: reason, _requested_by: by } }], { label: "Date renegotiated" });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="Renegotiate the date" footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={save} disabled={!reason.trim()}>Save</Button></>}>
      <div className="space-y-3">
        <p className="text-sm">{c.what}</p>
        <Field label="New date"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label="Why" hint="Kept in the commitment's history"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label="Asked for by"><Input value={by} onChange={(e) => setBy(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/** FR-CMT-6: a nudge to copy and send yourself; logging it stamps when. */
function Nudge({ c }: { c: Commitment }) {
  const { data, apply, toast } = useStore();
  const tz = tzOf(data);
  const [tone, setTone] = useState<NudgeTone>(c.slip_count >= 1 ? "firm" : "friendly");
  const person = data.people.find((p) => p.id === c.person_id) ?? null;
  const [text, setText] = useState(() => nudgeDraft(c, person, tone, tz));
  const pick = (t: NudgeTone) => { setTone(t); setText(nudgeDraft(c, person, t, tz)); };
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    toast({ text: "Copied. Paste it where you talk to them.", tone: "ok" });
  };
  return (
    <div className="sm:col-span-2">
      <div className="mb-1 flex items-center gap-2">
        <h4 className="text-xs font-semibold uppercase muted">Nudge</h4>
        <Select aria-label="Tone" className="py-0.5 text-xs" value={tone} onChange={(e) => pick(e.target.value as NudgeTone)}>
          <option value="friendly">Friendly</option><option value="firm">Firm</option>
        </Select>
        {c.nudged_at ? <span className="text-xs muted">Last nudged {fmtDay(c.nudged_at)}</span> : null}
      </div>
      <Textarea rows={3} aria-label="Nudge text" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-1 flex gap-2">
        <Button size="sm" onClick={copy}>Copy</Button>
        {person?.email ? <a className="self-center text-xs text-brand-600" href={`mailto:${person.email}?subject=${encodeURIComponent(c.what)}&body=${encodeURIComponent(text)}`}>Open in email</a> : null}
        <Button size="sm" onClick={() => apply([{ op: "update", entity: "commitment", id: c.id, fields: { nudged_at: new Date().toISOString() } }], { label: "Nudge logged" })}>Log as nudged</Button>
      </div>
    </div>
  );
}
