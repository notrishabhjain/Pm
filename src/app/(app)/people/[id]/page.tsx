"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { errorText, useStore } from "@/lib/data/store";
import { isOpenTask } from "@/lib/data/select";
import { formatDate } from "@/lib/dates";
import { personRecord } from "@/lib/metrics";
import { whatsappNumber } from "@/lib/followUp";
import { supabase } from "@/lib/supabase";
import type { Commitment, Person } from "@/lib/types";
import { Commitments } from "@/components/Commitments";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { btn, Button, Card, Empty, Field, Icon, Input, PageHeader, Select, Textarea } from "@/components/ui";

/** One person (FR-PPL-3): promises both ways, tasks waiting on them, notes together. */
export default function PersonPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const p = data.people.find((x) => x.id === id);
  if (!p) return <p className="text-base muted">This person is not here (deleted, or still loading).</p>;
  const save = (fields: Record<string, unknown>) => apply([{ op: "update", entity: "person", id: p.id, fields }], { quiet: true });
  const tasks = data.tasks.filter((t) => isOpenTask(t) && !t.tm_inbox && (t.waiting_person_id === p.id || t.assignee_person_id === p.id || t.from_person_id === p.id)
    // what is a promise is listed above
    && !data.commitments.some((c) => c.source_type === "task" && c.source_ref === t.id && !c.deleted_at));
  const notes = data.notes.filter((n) => n.attendee_ids.includes(p.id)).sort((a, b) => (b.held_at ?? b.created_at).localeCompare(a.held_at ?? a.created_at));
  const projects = data.projectPeople.filter((pp) => pp.person_id === p.id);
  const record = personRecord(data.commitments, p.id);
  return (
    <div>
      <PageHeader title={p.name} sub={[p.role, p.organisation].filter(Boolean).join(", ")} actions={<>
        <Link href={`/prep?people=${p.id}`} className={btn()}>Prep sheet</Link>
        <Button onClick={() => openAi({ action: "person_brief", focus: { entity: "person", id: p.id } })}><Icon name="sparkles" /> Brief me</Button>
        <Button tone="ghost" onClick={async () => { await apply([{ op: "delete", entity: "person", id: p.id }], { label: "Moved to Trash" }); router.push("/people"); }}>Delete</Button>
      </>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Commitments personId={p.id} />
          <Card title={`Tasks with ${p.name.split(" ")[0]} (${tasks.length})`}>
            {tasks.length ? tasks.map((t) => <DraggableTaskRow key={t.id} t={t} />) : <Empty>No open tasks.</Empty>}
          </Card>
        </div>
        <div className="space-y-4">
          {record.enough ? (
            <Card title="Their record, last 90 days">
              <div className="grid grid-cols-3 gap-2 text-center text-base">
                <RecordCount label="Kept on time" items={record.onTime} />
                <RecordCount label="Kept late" items={record.late} />
                <RecordCount label="Broken" items={record.broken} />
              </div>
            </Card>
          ) : null}
          <Card title="Details">
            <div className="space-y-2">
              <Field label="Name"><Input defaultValue={p.name} onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && save({ name: e.target.value.trim() })} /></Field>
              <Field label="Role"><Input defaultValue={p.role ?? ""} onBlur={(e) => save({ role: e.target.value || null })} /></Field>
              <Field label="Organisation"><Input defaultValue={p.organisation ?? ""} onBlur={(e) => save({ organisation: e.target.value || null })} /></Field>
              <Field label="Email"><Input type="email" defaultValue={p.email ?? ""} onBlur={(e) => save({ email: e.target.value || null })} /></Field>
              <Field label="Phone"><Input defaultValue={p.phone ?? ""} onBlur={(e) => e.target.value !== (p.phone ?? "") && save({ phone: e.target.value || null })} /></Field>
              {whatsappNumber(p.phone) ? <a className="inline-block text-base text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" href={`https://wa.me/${whatsappNumber(p.phone)}`} target="_blank" rel="noreferrer">Open WhatsApp chat</a> : null}
              <Field label="Importance"><Select className="w-full" value={p.importance} onChange={(e) => save({ importance: e.target.value })}><option value="normal">Normal</option><option value="key">Key</option></Select></Field>
              <Field label="Notes"><Textarea rows={3} defaultValue={p.notes ?? ""} onBlur={(e) => save({ notes: e.target.value || null })} /></Field>
              <SamePerson p={p} />
            </div>
          </Card>
          <Card title="Projects">
            {projects.length ? <ul className="space-y-1 text-base">{projects.map((pp) => <li key={pp.id}><Link className="hover:underline inline-flex min-h-11 items-center underline-offset-4" href={`/s/${pp.space_id}`}>{data.spaces.find((s) => s.id === pp.space_id)?.name}</Link> <span className="text-sm muted">· {pp.role}</span></li>)}</ul> : <Empty>Not on any project.</Empty>}
          </Card>
          <Card title="Meetings together">
            {notes.length ? <ul className="space-y-1 text-base">{notes.slice(0, 12).map((n) => <li key={n.id}><Link className="hover:underline inline-flex min-h-11 items-center underline-offset-4" href={`/notes?id=${n.id}`}>{n.title}</Link> <span className="text-sm muted">· {formatDate((n.held_at ?? n.created_at).slice(0, 10))}</span></li>)}</ul> : <Empty>No meeting notes.</Empty>}
          </Card>
        </div>
      </div>
    </div>
  );
}

function RecordCount({ label, items }: { label: string; items: Commitment[] }) {
  return (
    <details className="inset">
      <summary className="cursor-pointer list-none">
        <span className="block text-xl font-semibold">{items.length}</span>
        <span className="text-sm muted">{label}</span>
      </summary>
      <ul className="mt-1 space-y-1 text-left text-sm">
        {items.map((c) => <li key={c.id}><Link className="hover:underline inline-flex min-h-11 items-center underline-offset-4" href={`/commitments?id=${c.id}`}>{c.what}</Link></li>)}
      </ul>
    </details>
  );
}

/** "Priya" from one chat and "Priya Sharma" from another: makes the two entries one. */
function SamePerson({ p }: { p: Person }) {
  const { data, reload, toast } = useStore();
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const first = p.name.split(" ")[0].toLowerCase();
  const others = data.people.filter((x) => x.id !== p.id && !x.deleted_at)
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(first)) - Number(a.name.toLowerCase().startsWith(first)) || a.name.localeCompare(b.name));
  if (!others.length) return null;
  const picked = others.find((x) => x.id === other);
  const merge = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("pm_person_merge", { p_keep: p.id, p_gone: other });
    setBusy(false);
    if (error) { toast({ text: errorText(error), tone: "error" }); return; }
    setOther("");
    toast({ text: `${picked?.name} is now part of ${p.name}.`, tone: "ok" });
    await reload();
  };
  return (
    <div className="border-t line pt-2">
      <Field label="Listed twice?" hint="Pick the other entry. Everything on it moves here, and new tasks from either name come here too.">
        <Select className="w-full" value={other} onChange={(e) => setOther(e.target.value)}>
          <option value="">Choose the other entry…</option>
          {others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
      </Field>
      {picked ? <Button size="sm" className="mt-2" disabled={busy} onClick={merge}>Move {picked.name} into {p.name}</Button> : null}
    </div>
  );
}
