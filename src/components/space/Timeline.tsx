"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { addDays, todayIn } from "@/lib/dates";
import type { Phase, Space } from "@/lib/types";
import { Badge, Button, Card, Check, Field, Input, Modal, Textarea } from "../ui";
import { Gantt } from "./Gantt";

type Crit = Phase["entry_criteria"][number];

/** Timeline (FR-MTH-9, FR-DND-6, FR-DLV-5): the drawn plan, then phases with gates. */
export function Timeline({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const phases = data.phases.filter((p) => p.space_id === space.id).sort((a, b) => a.position - b.position);
  const [name, setName] = useState("");
  const [gate, setGate] = useState<Phase | null>(null);

  const add = async () => {
    if (!name.trim()) return;
    const last = phases.at(-1);
    const start = last?.end_on ? addDays(last.end_on, 1) : space.start_date ?? today;
    await apply([{ op: "create", entity: "phase", fields: { space_id: space.id, name: name.trim(), position: (last?.position ?? 0) + 1, start_on: start, end_on: addDays(start, 27) } }], { label: "Phase added" });
    setName("");
  };

  return (
    <div className="space-y-4">
      <Gantt space={space} />

      {space.methodology === "waterfall" || phases.length ? <Card title="Phases and gates">
        <ul className="divide-y line">
          {phases.map((p) => {
            const exitDone = p.exit_criteria.filter((c) => c.done).length;
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="font-medium">{p.name}</span>
                <Input type="date" className="w-36" aria-label="Start" value={p.start_on ?? ""} onChange={(e) => apply([{ op: "update", entity: "phase", id: p.id, fields: { start_on: e.target.value || null } }], { quiet: true })} />
                <Input type="date" className="w-36" aria-label="End" value={p.end_on ?? ""} onChange={(e) => apply([{ op: "update", entity: "phase", id: p.id, fields: { end_on: e.target.value || null } }], { quiet: true })} />
                <Badge className={p.gate_state === "passed" ? "bg-emerald-100 text-emerald-800" : p.gate_state === "failed" ? "bg-red-100 text-red-800" : ""}>gate {p.gate_state}</Badge>
                <span className="text-xs muted">exit {exitDone}/{p.exit_criteria.length}</span>
                <span className="flex-1" />
                <Button size="sm" onClick={() => setGate(p)}>Gate…</Button>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex gap-2">
          <Input placeholder="New phase (e.g. Discovery, Build, UAT, Launch)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <Button tone="primary" onClick={add}>Add phase</Button>
        </div>
      </Card> : null}
      {gate ? <GateEditor p={data.phases.find((x) => x.id === gate.id) ?? gate} onClose={() => setGate(null)} /> : null}
    </div>
  );
}

function GateEditor({ p, onClose }: { p: Phase; onClose: () => void }) {
  const { apply } = useStore();
  const [entry, setEntry] = useState<Crit[]>(p.entry_criteria);
  const [exit, setExit] = useState<Crit[]>(p.exit_criteria);
  const [note, setNote] = useState(p.override_note ?? "");
  const blocking = exit.filter((c) => c.mandatory && !c.done);
  const save = async (gate_state?: Phase["gate_state"]) => {
    await apply([{ op: "update", entity: "phase", id: p.id, fields: { entry_criteria: entry, exit_criteria: exit, override_note: note || null, ...(gate_state ? { gate_state } : {}) } }],
      { label: gate_state ? `Gate ${gate_state}` : "Saved" });
    onClose();
  };
  const List = ({ items, set, label }: { items: Crit[]; set: (c: Crit[]) => void; label: string }) => {
    const [t, setT] = useState("");
    return (
      <div>
        <h4 className="mb-1 text-xs font-semibold uppercase muted">{label}</h4>
        {items.map((c, i) => (
          <div key={i} className="flex items-center gap-2 py-0.5">
            <Check label={c.text} checked={c.done} onChange={(v) => set(items.map((x, j) => (j === i ? { ...x, done: v } : x)))} />
            <label className="ml-auto flex items-center gap-1 text-[11px] muted"><input type="checkbox" checked={!!c.mandatory} onChange={(e) => set(items.map((x, j) => (j === i ? { ...x, mandatory: e.target.checked } : x)))} />must</label>
            <button type="button" aria-label="Remove" className="text-xs muted" onClick={() => set(items.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <Input className="mt-1" placeholder="Add a criterion and press Enter" value={t} onChange={(e) => setT(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && t.trim()) { set([...items, { text: t.trim(), done: false, mandatory: true }]); setT(""); } }} />
      </div>
    );
  };
  return (
    <Modal open onClose={onClose} title={`${p.name}: gate`} footer={<>
      <Button tone="danger" onClick={() => save("failed")}>Fail gate</Button>
      <span className="flex-1" />
      <Button onClick={() => save()}>Save</Button>
      <Button tone="primary" disabled={!!blocking.length && !note.trim()} title={blocking.length && !note.trim() ? "Mandatory exit criteria are open: write an override note to pass anyway" : undefined} onClick={() => save("passed")}>Pass gate</Button>
    </>}>
      <div className="space-y-4">
        <List items={entry} set={setEntry} label="Entry criteria" />
        <List items={exit} set={setExit} label="Exit criteria" />
        <Field label="Override note" hint={blocking.length ? `${blocking.length} mandatory exit criterion open. Passing needs a note.` : "Only needed to pass with open mandatory criteria."}>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
