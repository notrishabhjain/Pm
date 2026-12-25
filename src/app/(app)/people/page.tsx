"use client";

import { useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/data/store";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select } from "@/components/ui";

/** People (FR-PPL-1): everyone you work with, with what is open between you. */
export default function PeoplePage() {
  const { data, apply } = useStore();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", organisation: "", role: "", email: "", importance: "normal" });
  const list = data.people.filter((p) => !q || (p.name + (p.organisation ?? "") + (p.role ?? "")).toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const openWith = (pid: string) => ({
    owe: data.commitments.filter((c) => c.person_id === pid && c.direction === "owe" && ["open", "at_risk", "renegotiated"].includes(c.status)).length,
    owed: data.commitments.filter((c) => c.person_id === pid && c.direction === "owed" && ["open", "at_risk", "renegotiated"].includes(c.status)).length,
    waiting: data.tasks.filter((t) => t.waiting_person_id === pid && t.category === "waiting" && !t.tm_inbox && !t.deleted_at && !data.commitments.some((c) => c.source_type === "task" && c.source_ref === t.id && !c.deleted_at)).length,
  });
  return (
    <div>
      <PageHeader title="People" actions={<><Input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-48" /><Button tone="primary" onClick={() => setAdding(true)}>Add person</Button></>} />
      {list.length ? (
        <ul className="panel divide-y line">
          {list.map((p) => {
            const o = openWith(p.id);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <Link href={`/people/${p.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{p.name}</Link>
                {p.importance === "key" ? <Badge className="bg-amber-100 text-amber-800">key</Badge> : null}
                <span className="text-xs muted">{[p.role, p.organisation].filter(Boolean).join(", ")}</span>
                {o.owe ? <Badge title="I owe them">I owe {o.owe}</Badge> : null}
                {o.owed ? <Badge title="They owe me">owes me {o.owed}</Badge> : null}
                {o.waiting ? <Badge title="Tasks waiting on them">waiting {o.waiting}</Badge> : null}
              </li>
            );
          })}
        </ul>
      ) : <Empty>No people yet. They are added by themselves from the tasks TaskMind finds in your chats, calls and mail, once you keep a task. You can also add someone here.</Empty>}
      {adding ? (
        <Modal open onClose={() => setAdding(false)} title="Add person" footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button tone="primary" disabled={!f.name.trim()} onClick={async () => {
          await apply([{ op: "create", entity: "person", fields: { name: f.name.trim(), organisation: f.organisation || null, role: f.role || null, email: f.email || null, importance: f.importance } }], { label: "Person added" });
          setAdding(false);
          setF({ name: "", organisation: "", role: "", email: "", importance: "normal" });
        }}>Add</Button></>}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name" className="col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Organisation"><Input value={f.organisation} onChange={(e) => setF({ ...f, organisation: e.target.value })} /></Field>
            <Field label="Role"><Input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Importance"><Select className="w-full" value={f.importance} onChange={(e) => setF({ ...f, importance: e.target.value })}><option value="normal">Normal</option><option value="key">Key</option></Select></Field>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
