"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { statusFor, tzOf } from "@/lib/data/select";
import { todayIn } from "@/lib/dates";
import { SPACE_TEMPLATES, templateOps } from "@/lib/templates";
import type { CustomField, Space } from "@/lib/types";
import { Button, Card, Field, Input, Select } from "@/components/ui";

const KIND_LABEL: Record<CustomField["kind"], string> = { text: "Text", select: "Choice", date: "Date", number: "Number" };

/** FR-SRC-3: custom fields for the tasks of one space. */
export function CustomFieldsEditor({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const fields = data.customFields.filter((f) => f.space_id === space.id).sort((a, b) => a.position - b.position);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CustomField["kind"]>("text");
  const [options, setOptions] = useState("");
  const parseOptions = (s: string) => s.split(",").map((o) => o.trim()).filter(Boolean);
  const add = async () => {
    if (!name.trim()) return;
    if (kind === "select" && !parseOptions(options).length) return;
    const res = await apply([{ op: "create", entity: "custom_field", fields: {
      space_id: space.id, name: name.trim(), kind, options: kind === "select" ? parseOptions(options) : [], position: (fields.at(-1)?.position ?? 0) + 1,
    } }], { label: "Field added" });
    if (res) { setName(""); setOptions(""); }
  };
  return (
    <Card title="Custom fields" actions={<span className="text-xs muted">Shown on this space&apos;s tasks</span>}>
      <ul className="space-y-1.5">
        {fields.map((f) => (
          <li key={f.id} className="flex items-center gap-2 text-sm">
            <Input aria-label="Field name" className="min-w-0 flex-1 py-1" defaultValue={f.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== f.name && apply([{ op: "update", entity: "custom_field", id: f.id, fields: { name: e.target.value.trim() } }], { quiet: true })} />
            <span className="w-16 text-xs muted">{KIND_LABEL[f.kind]}</span>
            {f.kind === "select" ? (
              <Input aria-label="Choices" className="w-40 py-1 text-xs" defaultValue={f.options.join(", ")}
                onBlur={(e) => { const o = parseOptions(e.target.value); if (o.length && o.join() !== f.options.join()) void apply([{ op: "update", entity: "custom_field", id: f.id, fields: { options: o } }], { quiet: true }); }} />
            ) : null}
            <button type="button" aria-label={`Delete ${f.name}`} className="text-xs muted"
              onClick={() => { if (confirm(`Delete the field ${f.name}? Values on tasks are kept but hidden.`)) void apply([{ op: "delete", entity: "custom_field", id: f.id }], { label: "Field deleted" }); }}>✕</button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Input className="min-w-0 flex-1" placeholder="New field, e.g. Customer" value={name} onChange={(e) => setName(e.target.value)} />
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as CustomField["kind"])}>
          {(Object.keys(KIND_LABEL) as CustomField["kind"][]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </Select>
        {kind === "select" ? <Input placeholder="Choices, comma separated" value={options} onChange={(e) => setOptions(e.target.value)} /> : null}
        <Button onClick={add} disabled={!name.trim() || (kind === "select" && !parseOptions(options).length)}>Add</Button>
      </div>
    </Card>
  );
}

/** FR-SPC-5: start a space from a template. */
export function ApplyTemplate({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const [id, setId] = useState(SPACE_TEMPLATES[0].id);
  const [start, setStart] = useState(space.start_date ?? todayIn(tz));
  const tpl = SPACE_TEMPLATES.find((t) => t.id === id)!;
  const go = () => {
    const ops = templateOps(tpl, space.id, start, tz, (c) => statusFor(data, space.id, c));
    if (!confirm(`Add ${tpl.deliverables.length} deliverables, ${tpl.tasks.length} tasks and ${tpl.routines.length} routines from "${tpl.name}" to ${space.name}?`)) return;
    return apply(ops, { label: `Template applied: ${tpl.name}` });
  };
  return (
    <Card title="Start from a template">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Template" hint={tpl.about}>
          <Select className="w-full" value={id} onChange={(e) => setId(e.target.value)}>
            {SPACE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
        <Field label="Dates count from"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      </div>
      <p className="mt-2 text-xs muted">
        {[tpl.deliverables.length && `${tpl.deliverables.length} deliverables`, tpl.tasks.length && `${tpl.tasks.length} tasks`, tpl.routines.length && `${tpl.routines.length} routines`].filter(Boolean).join(", ")}.
        Everything is added to what is already here and can be changed or undone.
      </p>
      <Button className="mt-2" onClick={go} disabled={!start}>Apply template</Button>
    </Card>
  );
}
