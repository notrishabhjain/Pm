"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { describeRule, isValidRule } from "@/lib/recurrence";
import { todayIn } from "@/lib/dates";
import { supabase } from "@/lib/supabase";
import { PRIORITIES, type Priority, type Routine, type RoutineItem } from "@/lib/types";
import { Badge, Button, Card, Check, Empty, Field, Icon, IconButton, Input, Modal, Select } from "@/components/ui";

const RULES = [
  { id: "DAILY", label: "Every day" }, { id: "WEEKLY", label: "Every week" }, { id: "CUSTOM:2W", label: "Every 2 weeks" },
  { id: "MONTHLY", label: "Every month" }, { id: "CUSTOM:3M", label: "Every quarter" }, { id: "YEARLY", label: "Every year" },
];

/**
 * FR-PLN-5: routines. A routine makes a checklist of tasks each time it comes
 * round; items can be due a few days after the start.
 */
export function Routines({ spaceId }: { spaceId?: string | null }) {
  const { data, apply, reload, toast } = useStore();
  const [edit, setEdit] = useState<Routine | "new" | null>(null);
  const list = data.routines.filter((r) => spaceId === undefined || r.space_id === spaceId);
  const runNow = async () => {
    const { error } = await supabase.rpc("pm_run_my_routines");
    if (error) toast({ text: error.message, tone: "error" });
    else { toast({ text: "Routines checked", tone: "ok" }); await reload(); }
  };
  return (
    <Card title="Routines" actions={<>
      <Button size="sm" onClick={runNow} title="Make any checklists that are due now">Run due</Button>
      <Button size="sm" tone="primary" onClick={() => setEdit("new")}><Icon name="plus" /> Routine</Button>
    </>}>
      {list.length ? (
        <ul className="space-y-1">
          {list.map((r) => (
            <li key={r.id} className="flex items-center gap-2 rounded-md px-1 py-1 text-base hover:bg-surface-2">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEdit(r)}>
                <span className="block break-words">{r.name}</span>
                <span className="block text-sm muted">{describeRule(r.rule)} · next {r.next_on} · {r.items.length} item{r.items.length === 1 ? "" : "s"}
                  {spaceId === undefined && r.space_id ? ` · ${data.spaces.find((s) => s.id === r.space_id)?.name ?? ""}` : ""}</span>
              </button>
              {!r.active ? <Badge>paused</Badge> : null}
            </li>
          ))}
        </ul>
      ) : <Empty>No routines. A routine makes the same checklist every week, month or quarter: a status pack, a planning prep, a review.</Empty>}
      {edit ? <RoutineEditor routine={edit === "new" ? null : edit} spaceId={spaceId ?? null} onClose={() => setEdit(null)} save={apply} tz={tzOf(data)} /> : null}
    </Card>
  );
}

function RoutineEditor({ routine, spaceId, onClose, save, tz }: {
  routine: Routine | null; spaceId: string | null; onClose: () => void; tz: string;
  save: ReturnType<typeof useStore>["apply"];
}) {
  const { data } = useStore();
  const [name, setName] = useState(routine?.name ?? "");
  const [rule, setRule] = useState(routine?.rule ?? "WEEKLY");
  const [nextOn, setNextOn] = useState(routine?.next_on ?? todayIn(tz));
  const [space, setSpace] = useState<string>(routine?.space_id ?? spaceId ?? "");
  const [active, setActive] = useState(routine?.active ?? true);
  const [items, setItems] = useState<RoutineItem[]>(routine?.items?.length ? routine.items : [{ title: "" }]);
  const setItem = (i: number, patch: Partial<RoutineItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const clean = items.filter((i) => i.title.trim()).map((i) => ({ ...i, title: i.title.trim() }));
  const ok = name.trim() && isValidRule(rule) && nextOn && clean.length;
  const submit = async () => {
    if (!ok) return;
    const fields = { name: name.trim(), rule, next_on: nextOn, space_id: space || null, active, items: clean };
    const res = await save([routine ? { op: "update", entity: "routine", id: routine.id, fields } : { op: "create", entity: "routine", fields }], { label: routine ? "Routine saved" : "Routine added" });
    if (res) onClose();
  };
  return (
    <Modal open onClose={onClose} title={routine ? "Edit routine" : "New routine"} wide footer={<>
      {routine ? <Button tone="danger" onClick={async () => { if (await save([{ op: "delete", entity: "routine", id: routine.id }], { label: "Routine deleted" })) onClose(); }}>Delete</Button> : null}
      <span className="flex-1" />
      <Button onClick={onClose}>Cancel</Button>
      <Button tone="primary" disabled={!ok} onClick={submit}>Save</Button>
    </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Monthly status pack" /></Field>
        <Field label="Repeats">
          <Select className="w-full" value={rule} onChange={(e) => setRule(e.target.value)}>
            {RULES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            {!RULES.some((r) => r.id === rule) ? <option value={rule}>{describeRule(rule) ?? rule}</option> : null}
          </Select>
        </Field>
        <Field label="Next on"><Input type="date" value={nextOn} onChange={(e) => setNextOn(e.target.value)} /></Field>
        <Field label="Space">
          <Select className="w-full" value={space} onChange={(e) => setSpace(e.target.value)}>
            <option value="">None (personal)</option>
            {data.spaces.filter((s) => !s.archived_at).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <div className="flex items-end pb-2"><Check label="Active" checked={active} onChange={setActive} /></div>
      </div>
      <div className="mt-4">
        <div className="mb-1 text-base font-semibold">Checklist</div>
        <ul className="space-y-2">
          {items.map((it, i) => (
            <li key={i} className="flex items-center gap-2">
              <Input aria-label="Item" className="min-w-0 flex-1" value={it.title} onChange={(e) => setItem(i, { title: e.target.value })} placeholder="Item" />
              <Input aria-label="Due days after start" type="number" min={0} max={365} className="w-20" value={it.offset_days ?? 0} onChange={(e) => setItem(i, { offset_days: Math.max(0, Number(e.target.value) || 0) })} title="Due this many days after the routine's date" />
              <Select aria-label="Priority" value={it.priority ?? "P2"} onChange={(e) => setItem(i, { priority: e.target.value as Priority })}>
                {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
              </Select>
              <IconButton icon="x" label="Remove item" onClick={() => setItems(items.filter((_, j) => j !== i))} />
            </li>
          ))}
        </ul>
        <Button size="sm" className="mt-2" onClick={() => setItems([...items, { title: "" }])}><Icon name="plus" /> Item</Button>
        <p className="mt-2 text-sm muted">The number is how many days after the routine&apos;s date the item is due. If the app was not opened for a while, only the latest missed checklist is made.</p>
      </div>
    </Modal>
  );
}
