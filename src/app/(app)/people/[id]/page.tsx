"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useStore } from "@/lib/data/store";
import { isOpenTask } from "@/lib/data/select";
import { formatDate } from "@/lib/dates";
import { personRecord } from "@/lib/metrics";
import type { Commitment } from "@/lib/types";
import { Commitments } from "@/components/Commitments";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { Button, Card, Empty, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";

/** One person (FR-PPL-3): promises both ways, tasks waiting on them, notes together. */
export default function PersonPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const p = data.people.find((x) => x.id === id);
  if (!p) return <p className="text-sm muted">This person is not here (deleted, or still loading).</p>;
  const save = (fields: Record<string, unknown>) => apply([{ op: "update", entity: "person", id: p.id, fields }], { quiet: true });
  const tasks = data.tasks.filter((t) => isOpenTask(t) && (t.waiting_person_id === p.id || t.assignee_person_id === p.id));
  const notes = data.notes.filter((n) => n.attendee_ids.includes(p.id)).sort((a, b) => (b.held_at ?? b.created_at).localeCompare(a.held_at ?? a.created_at));
  const projects = data.projectPeople.filter((pp) => pp.person_id === p.id);
  const record = personRecord(data.commitments, p.id);
  return (
    <div>
      <PageHeader title={p.name} sub={[p.role, p.organisation].filter(Boolean).join(", ")} actions={<>
        <Link href={`/prep?people=${p.id}`} className="inline-flex items-center rounded-lg border line px-3 py-1.5 text-sm hover:bg-black/5">Prep sheet</Link>
        <Button onClick={() => openAi({ action: "person_brief", focus: { entity: "person", id: p.id } })}>✨ Brief me</Button>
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
              <div className="grid grid-cols-3 gap-2 text-center text-sm">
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
              <Field label="Phone"><Input defaultValue={p.phone ?? ""} onBlur={(e) => save({ phone: e.target.value || null })} /></Field>
              <Field label="Importance"><Select className="w-full" value={p.importance} onChange={(e) => save({ importance: e.target.value })}><option value="normal">Normal</option><option value="key">Key</option></Select></Field>
              <Field label="Notes"><Textarea rows={3} defaultValue={p.notes ?? ""} onBlur={(e) => save({ notes: e.target.value || null })} /></Field>
            </div>
          </Card>
          <Card title="Projects">
            {projects.length ? <ul className="space-y-1 text-sm">{projects.map((pp) => <li key={pp.id}><Link className="hover:underline" href={`/s/${pp.space_id}`}>{data.spaces.find((s) => s.id === pp.space_id)?.name}</Link> <span className="text-xs muted">· {pp.role}</span></li>)}</ul> : <Empty>Not on any project.</Empty>}
          </Card>
          <Card title="Meetings together">
            {notes.length ? <ul className="space-y-1 text-sm">{notes.slice(0, 12).map((n) => <li key={n.id}><Link className="hover:underline" href={`/notes?id=${n.id}`}>{n.title}</Link> <span className="text-xs muted">· {formatDate((n.held_at ?? n.created_at).slice(0, 10))}</span></li>)}</ul> : <Empty>No meeting notes.</Empty>}
          </Card>
        </div>
      </div>
    </div>
  );
}

function RecordCount({ label, items }: { label: string; items: Commitment[] }) {
  return (
    <details className="rounded border line p-2">
      <summary className="cursor-pointer list-none">
        <span className="block text-xl font-semibold">{items.length}</span>
        <span className="text-xs muted">{label}</span>
      </summary>
      <ul className="mt-1 space-y-0.5 text-left text-xs">
        {items.map((c) => <li key={c.id}><Link className="hover:underline" href={`/commitments?id=${c.id}`}>{c.what}</Link></li>)}
      </ul>
    </details>
  );
}
