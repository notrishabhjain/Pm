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
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-base">
                <Link href={`/people/${p.id}`} className="block min-w-[10rem] flex-1 break-words font-semibold underline-offset-4 hover:underline">
                  {p.name}
                  <span className="block text-sm font-normal muted">{[p.role, p.organisation].filter(Boolean).join(", ") || "No role yet"}</span>
                </Link>
                <span className="flex flex-wrap gap-2">
                  {p.importance === "key" ? <Badge className="bg-warn-soft text-warn">Key person</Badge> : null}
                  {o.owe ? <Badge title="I owe them">I owe {o.owe}</Badge> : null}
                  {o.owed ? <Badge title="They owe me">Owes me {o.owed}</Badge> : null}
                  {o.waiting ? <Badge title="Tasks waiting on them">Waiting {o.waiting}</Badge> : null}
                </span>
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
