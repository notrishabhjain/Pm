"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { personName, tzOf } from "@/lib/data/select";
import { suggestHealth } from "@/lib/health";
import { formatDate, startOfWeek, todayIn } from "@/lib/dates";
import type { Decision, Health, RaidItem, Space, StatusUpdate } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { Badge, Button, Card, cx, Empty, Field, HealthDot, Icon, Input, Menu, Modal, Select, Tabs, Textarea, HEALTH_WORD } from "../ui";
import { Attachments } from "../Attachments";

const RAID_STATUS: Record<RaidItem["kind"], RaidItem["status"][]> = {
  risk: ["open", "mitigating", "occurred", "closed"],
  issue: ["open", "resolved", "closed"],
  assumption: ["open", "validated", "invalid"],
};

/** RAID log (FR-RSK-1..4): risks scored likelihood × impact, issues, assumptions. */
export function Raid({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const [kind, setKind] = useState<RaidItem["kind"]>("risk");
  const [edit, setEdit] = useState<RaidItem | "new" | null>(null);
  const items = data.raid.filter((r) => r.space_id === space.id && r.kind === kind).sort((a, b) => b.score - a.score);
  const risks = data.raid.filter((r) => r.space_id === space.id && r.kind === "risk" && ["open", "mitigating"].includes(r.status));
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs label="RAID" value={kind} onChange={setKind} tabs={[
          { id: "risk", label: `Risks (${data.raid.filter((r) => r.space_id === space.id && r.kind === "risk").length})` },
          { id: "issue", label: `Issues (${data.raid.filter((r) => r.space_id === space.id && r.kind === "issue").length})` },
          { id: "assumption", label: `Assumptions (${data.raid.filter((r) => r.space_id === space.id && r.kind === "assumption").length})` },
        ]} />
        <div className="mb-4 flex gap-2">
          {kind === "risk" ? <Button size="sm" onClick={() => openAi({ action: "risks_propose", spaceId: space.id, focus: { entity: "space", id: space.id } })}><Icon name="sparkles" /> Propose risks</Button> : null}
          <Button size="sm" tone="primary" onClick={() => setEdit("new")}>New {kind}</Button>
        </div>
      </div>
      {kind === "risk" && risks.length ? (
        <div className="mb-4 inline-grid grid-cols-[auto_repeat(3,3rem)] gap-1 text-center text-sm" aria-label="Risk heat map">
          <span />{[1, 2, 3].map((i) => <span key={i} className="muted">impact {i}</span>)}
          {[3, 2, 1].map((l) => (
            <div key={l} className="contents">
              <span className="pr-1 text-right muted">likelihood {l}</span>
              {[1, 2, 3].map((i) => {
                const n = risks.filter((r) => r.likelihood === l && r.impact === i).length;
                const s = l * i;
                return <span key={i} className={cx("flex h-10 items-center justify-center rounded-sm font-semibold", s >= 6 ? "bg-bad-soft" : s >= 3 ? "bg-warn-soft" : "bg-ok-soft")}>{n || ""}</span>;
              })}
            </div>
          ))}
        </div>
      ) : null}
      {items.length ? (
        <ul className="panel divide-y line">
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-base">
              {r.kind === "risk" ? <Badge className={r.score >= 6 ? "bg-bad-soft text-bad" : r.score >= 3 ? "bg-warn-soft text-warn" : ""} title="likelihood × impact">{r.score || "—"}</Badge> : null}
              {r.kind === "issue" && r.severity ? <Badge>{r.severity}</Badge> : null}
              <button type="button" className="min-w-0 flex-1 break-words text-left hover:underline min-h-11 underline-offset-4" onClick={() => setEdit(r)}>{r.title}</button>
              <span className="text-sm muted">{personName(data, r.owner_person_id)}</span>
              <Select aria-label="Status" className="py-1 text-sm" value={r.status} onChange={(e) => apply([{ op: "update", entity: "raid", id: r.id, fields: { status: e.target.value } }])}>
                {RAID_STATUS[r.kind].map((s) => <option key={s}>{s}</option>)}
              </Select>
            </li>
          ))}
        </ul>
      ) : <Empty>No {kind}s logged.</Empty>}
      {edit ? <RaidEditor item={edit === "new" ? null : edit} kind={kind} space={space} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function RaidEditor({ item, kind, space, onClose }: { item: RaidItem | null; kind: RaidItem["kind"]; space: Space; onClose: () => void }) {
  const { data, apply } = useStore();
  const [f, setF] = useState<Partial<RaidItem>>(item ?? { kind, title: "", likelihood: 2, impact: 2, status: "open" });
  const set = (p: Partial<RaidItem>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    const fields = { title: f.title, description: f.description ?? null, likelihood: f.likelihood ?? null, impact: f.impact ?? null, severity: f.severity ?? null,
      owner_person_id: f.owner_person_id ?? null, mitigation: f.mitigation ?? null, review_on: f.review_on ?? null, validate_by: f.validate_by ?? null, due_at: f.due_at ?? null };
    if (item) await apply([{ op: "update", entity: "raid", id: item.id, fields }], { label: "Saved" });
    else await apply([{ op: "create", entity: "raid", fields: { ...fields, kind, space_id: space.id, status: "open" } }], { label: `${kind} logged` });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={item ? item.title : `New ${kind}`} footer={<>
      {item ? <Button tone="danger" size="sm" onClick={async () => { await apply([{ op: "delete", entity: "raid", id: item.id }], { label: "Moved to Trash" }); onClose(); }}>Delete</Button> : null}
      <span className="flex-1" /><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={save} disabled={!f.title?.trim()}>Save</Button>
    </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Title" className="col-span-2"><Input value={f.title ?? ""} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Description" className="col-span-2"><Textarea rows={3} value={f.description ?? ""} onChange={(e) => set({ description: e.target.value })} /></Field>
        {kind === "risk" ? (
          <>
            <Field label="Likelihood (1-3)"><Select className="w-full" value={f.likelihood ?? 2} onChange={(e) => set({ likelihood: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</Select></Field>
            <Field label="Impact (1-3)"><Select className="w-full" value={f.impact ?? 2} onChange={(e) => set({ impact: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</Select></Field>
            <Field label="Mitigation" className="col-span-2"><Textarea rows={2} value={f.mitigation ?? ""} onChange={(e) => set({ mitigation: e.target.value })} /></Field>
            <Field label="Review on"><Input type="date" value={f.review_on ?? ""} onChange={(e) => set({ review_on: e.target.value || null })} /></Field>
          </>
        ) : null}
        {kind === "issue" ? (
          <Field label="Severity"><Select className="w-full" value={f.severity ?? "medium"} onChange={(e) => set({ severity: e.target.value as RaidItem["severity"] })}>{["low", "medium", "high", "critical"].map((n) => <option key={n}>{n}</option>)}</Select></Field>
        ) : null}
        {kind === "assumption" ? <Field label="Validate by"><Input type="date" value={f.validate_by ?? ""} onChange={(e) => set({ validate_by: e.target.value || null })} /></Field> : null}
        <Field label="Owner"><Select className="w-full" value={f.owner_person_id ?? ""} onChange={(e) => set({ owner_person_id: e.target.value || null })}><option value="">Me</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        {item ? <div className="col-span-2"><Attachments entityType="raid" entityId={item.id} /></div> : null}
      </div>
    </Modal>
  );
}

/** Decision log (FR-DEC-1..3). */
export function Decisions({ spaceId }: { spaceId?: string }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const [edit, setEdit] = useState<Decision | "new" | null>(null);
  const rows = data.decisions.filter((d) => !spaceId || d.space_id === spaceId).sort((a, b) => (b.decided_on ?? b.created_at).localeCompare(a.decided_on ?? a.created_at));
  return (
    <div>
      <div className="mb-3 flex justify-end gap-2">
        <Button size="sm" onClick={() => openAi({ action: "decision_draft", title: "Draft decision records from text" })}><Icon name="sparkles" /> From text</Button>
        <Button size="sm" tone="primary" onClick={() => setEdit("new")}>New decision</Button>
      </div>
      {rows.length ? (
        <ul className="panel divide-y line">
          {rows.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-base">
              <Badge className={d.status === "decided" ? "bg-ok-soft text-ok" : d.status === "reversed" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"}>{d.status}</Badge>
              <button type="button" className="min-w-0 flex-1 break-words text-left hover:underline min-h-11 underline-offset-4" onClick={() => setEdit(d)}>{d.title}</button>
              <span className="text-sm muted">{d.decider ?? ""} {d.decided_on ? formatDate(d.decided_on) : d.needed_by ? `needed by ${formatDate(d.needed_by)}` : ""}</span>
              <Menu label={<Icon name="ellipsis" />} ariaLabel="More actions" items={[
                { label: "Mark decided", onClick: () => apply([{ op: "update", entity: "decision", id: d.id, fields: { status: "decided", decided_on: d.decided_on ?? new Date().toISOString().slice(0, 10) } }]) },
                { label: "Reverse", onClick: () => apply([{ op: "update", entity: "decision", id: d.id, fields: { status: "reversed" } }]) },
                { label: "Delete", danger: true, onClick: () => apply([{ op: "delete", entity: "decision", id: d.id }], { label: "Moved to Trash" }) },
              ]} />
            </li>
          ))}
        </ul>
      ) : <Empty>No decisions recorded.</Empty>}
      {edit ? <DecisionEditor d={edit === "new" ? null : edit} spaceId={spaceId} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function DecisionEditor({ d, spaceId, onClose }: { d: Decision | null; spaceId?: string; onClose: () => void }) {
  const { data, apply } = useStore();
  const [f, setF] = useState<Partial<Decision>>(d ?? { title: "", status: "proposed", space_id: spaceId ?? null });
  const set = (p: Partial<Decision>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    const fields = { title: f.title, context: f.context ?? null, options: f.options ?? null, decider: f.decider ?? null, status: f.status, decided_on: f.decided_on ?? null, needed_by: f.needed_by ?? null, space_id: f.space_id ?? null };
    await apply([d ? { op: "update", entity: "decision", id: d.id, fields } : { op: "create", entity: "decision", fields }], { label: "Decision saved" });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={d ? "Decision" : "New decision"} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={save} disabled={!f.title?.trim()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Decision" className="col-span-2"><Input value={f.title ?? ""} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Context" className="col-span-2"><Textarea rows={3} value={f.context ?? ""} onChange={(e) => set({ context: e.target.value })} /></Field>
        <Field label="Options considered" className="col-span-2"><Textarea rows={2} value={f.options ?? ""} onChange={(e) => set({ options: e.target.value })} /></Field>
        <Field label="Decided by"><Input value={f.decider ?? ""} onChange={(e) => set({ decider: e.target.value })} /></Field>
        <Field label="Status"><Select className="w-full" value={f.status} onChange={(e) => set({ status: e.target.value as Decision["status"] })}><option value="proposed">proposed</option><option value="decided">decided</option><option value="reversed">reversed</option></Select></Field>
        <Field label="Needed by"><Input type="date" value={f.needed_by ?? ""} onChange={(e) => set({ needed_by: e.target.value || null })} /></Field>
        <Field label="Decided on"><Input type="date" value={f.decided_on ?? ""} onChange={(e) => set({ decided_on: e.target.value || null })} /></Field>
        <Field label="Space" className="col-span-2"><Select className="w-full" value={f.space_id ?? ""} onChange={(e) => set({ space_id: e.target.value || null })}><option value="">None</option>{data.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        {d?.source_quote ? <p className="col-span-2 border-l-2 border-brand pl-2 text-sm italic">“{d.source_quote}”</p> : null}
        {d ? <div className="col-span-2"><Attachments entityType="decision" entityId={d.id} /></div> : null}
      </div>
    </Modal>
  );
}

/** Weekly status updates (FR-PRJ-4): health, summary, next steps, blockers, asks. */
export function Updates({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const week = startOfWeek(todayIn(tz), data.profile?.week_start ?? 1);
  const list = data.updates.filter((u) => u.space_id === space.id).sort((a, b) => b.week_of.localeCompare(a.week_of));
  const current = list.find((u) => u.week_of === week);
  const sug = suggestHealth({ deliverables: data.deliverables.filter((d) => d.space_id === space.id), risks: data.raid.filter((r) => r.space_id === space.id), commitments: data.commitments.filter((c) => c.space_id === space.id) }, tz);
  const [f, setF] = useState<Partial<StatusUpdate>>(current ?? { health: space.health });
  const save = async () => {
    const fields = { health: f.health, summary: f.summary ?? null, next_steps: f.next_steps ?? null, blockers: f.blockers ?? null, asks: f.asks ?? null };
    await apply([
      current ? { op: "update", entity: "update", id: current.id, fields } : { op: "create", entity: "update", fields: { ...fields, space_id: space.id, week_of: week } },
      { op: "update", entity: "space", id: space.id, fields: { health: f.health } },
    ], { label: "Update saved" });
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={`This week (from ${formatDate(week)})`}>
        <div className="space-y-3">
          <Field label="Health" hint={sug.health !== f.health ? `Suggested: ${HEALTH_WORD[sug.health].toLowerCase()}, because ${sug.reasons.slice(0, 2).join("; ")}` : undefined}>
            <Select className="w-full" value={f.health} onChange={(e) => setF((x) => ({ ...x, health: e.target.value as Health }))}>
              <option value="green">On track</option><option value="amber">At risk</option><option value="red">Off track</option>
            </Select>
          </Field>
          <Field label="Summary"><Textarea rows={3} value={f.summary ?? ""} onChange={(e) => setF((x) => ({ ...x, summary: e.target.value }))} /></Field>
          <Field label="Next steps"><Textarea rows={2} value={f.next_steps ?? ""} onChange={(e) => setF((x) => ({ ...x, next_steps: e.target.value }))} /></Field>
          <Field label="Blockers"><Textarea rows={2} value={f.blockers ?? ""} onChange={(e) => setF((x) => ({ ...x, blockers: e.target.value }))} /></Field>
          <Field label="Asks"><Textarea rows={2} value={f.asks ?? ""} onChange={(e) => setF((x) => ({ ...x, asks: e.target.value }))} /></Field>
          <Button tone="primary" onClick={save}>Save update</Button>
        </div>
      </Card>
      <Card title="Earlier updates">
        {list.filter((u) => u.week_of !== week).length ? (
          <ul className="space-y-3 text-base">
            {list.filter((u) => u.week_of !== week).map((u) => (
              <li key={u.id}>
                <div className="flex items-center gap-2 font-semibold"><HealthDot h={u.health} /> Week of {formatDate(u.week_of)}</div>
                {u.summary ? <p className="whitespace-pre-wrap">{u.summary}</p> : null}
                {u.blockers ? <p className="text-sm text-bad">Blockers: {u.blockers}</p> : null}
              </li>
            ))}
          </ul>
        ) : <Empty>No earlier updates.</Empty>}
      </Card>
    </div>
  );
}
