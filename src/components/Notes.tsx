"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/data/store";
import { spaceName, statusFor, tzOf } from "@/lib/data/select";
import { fromZoned, toZoned, formatDate } from "@/lib/dates";
import type { Note } from "@/lib/types";
import { Attachments } from "./Attachments";
import { MEETING_TEMPLATES } from "@/lib/templates";
import { useUi } from "./shell/ui-state";
import { Button, cx, Empty, Field, Icon, Input, Menu, Select, Textarea } from "./ui";

/** Notes and meeting notes (FR-MTG-1..5): any line can become a task, a promise or a decision. */
export function Notes({ spaceId, focusId }: { spaceId?: string; focusId?: string | null }) {
  const { data, apply } = useStore();
  const [sel, setSel] = useState<string | null>(focusId ?? null);
  const [q, setQ] = useState("");
  useEffect(() => { if (focusId) setSel(focusId); }, [focusId]);
  const notes = data.notes.filter((n) => (!spaceId || n.space_id === spaceId) && (!q || (n.title + n.body).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.held_at ?? b.created_at).localeCompare(a.held_at ?? a.created_at));
  const note = data.notes.find((n) => n.id === sel);

  const create = async (kind: Note["kind"]) => {
    const id = crypto.randomUUID();
    await apply([{ op: "create", entity: "note", id, fields: { title: kind === "meeting" ? "Meeting" : "Note", kind, body: "", space_id: spaceId ?? null, held_at: kind === "meeting" ? new Date().toISOString() : null } }], { quiet: true });
    setSel(id);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <div>
        <div className="mb-2 flex gap-2">
          <Button size="sm" tone="primary" onClick={() => create("meeting")}><Icon name="plus" /> Meeting</Button>
          <Button size="sm" onClick={() => create("general")}><Icon name="plus" /> Note</Button>
        </div>
        <Input placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
        <ul className="panel max-h-[70vh] divide-y line overflow-y-auto">
          {notes.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => setSel(n.id)} className={cx("block w-full px-3 py-2 text-left text-base", sel === n.id ? "bg-brand-soft" : "hover:bg-surface-2")}>
                <span className="block break-words font-semibold">{n.kind === "meeting" ? <><Icon name="calendar" className="size-4" /> </> : null}{n.title || "Untitled"}</span>
                <span className="block break-words text-sm muted">{n.held_at ? formatDate(n.held_at.slice(0, 10)) : formatDate(n.created_at.slice(0, 10))}{!spaceId && n.space_id ? ` · ${spaceName(data, n.space_id)}` : ""}</span>
              </button>
            </li>
          ))}
          {!notes.length ? <li className="p-3 text-base muted">No notes.</li> : null}
        </ul>
      </div>
      {note ? <NoteEditor key={note.id} n={note} onDeleted={() => setSel(null)} /> : <Empty>Pick a note or make one.</Empty>}
    </div>
  );
}

function NoteEditor({ n, onDeleted }: { n: Note; onDeleted: () => void }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const [title, setTitle] = useState(n.title);
  const [body, setBody] = useState(n.body);
  const [agenda, setAgenda] = useState(n.agenda ?? "");
  const save = (fields: Record<string, unknown>) => apply([{ op: "update", entity: "note", id: n.id, fields }], { quiet: true });
  const held = n.held_at ? toZoned(n.held_at, tz) : null;
  const lines = body.split("\n").map((l) => l.replace(/^\s*[-*•]\s*(\[[ x]\]\s*)?/, "").trim()).filter((l) => l.length > 2);

  const lineTo = async (line: string, what: "task" | "owe" | "owed" | "decision") => {
    if (what === "task") {
      await apply([{ op: "create", entity: "task", fields: { title: line, space_id: n.space_id, status_id: n.space_id ? statusFor(data, n.space_id, "todo") : null, source_type: "note", source_label: n.title, evidence: line } }], { label: "Task made from note" });
    } else if (what === "decision") {
      await apply([{ op: "create", entity: "decision", fields: { title: line, space_id: n.space_id, status: "decided", decided_on: held?.date ?? null, source_quote: line } }], { label: "Decision recorded" });
    } else {
      await apply([{ op: "create", entity: "commitment", fields: { what: line, direction: what, space_id: n.space_id, source_type: "meeting", source_quote: line, source_ref: n.id } }], { label: "Commitment recorded" });
    }
  };

  return (
    <div className="panel space-y-3 p-4">
      <div className="flex items-center gap-2">
        <Input className="text-lg font-semibold" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== n.title && save({ title })} aria-label="Title" />
        <Menu tone="ghost" label={<><Icon name="sparkles" />AI</>} items={[
          { label: "Summarise and extract actions", onClick: () => openAi({ action: "meeting_extract", focus: { entity: "note", id: n.id }, source: body }) },
          { label: "Draft an agenda", onClick: () => openAi({ action: "agenda_draft", focus: { entity: "note", id: n.id }, onText: (t) => { setAgenda(t); void save({ agenda: t }); } }) },
        ]} />
        <Menu label={<Icon name="ellipsis" />} ariaLabel="More actions" items={[{ label: "Delete note", danger: true, onClick: async () => { await apply([{ op: "delete", entity: "note", id: n.id }], { label: "Moved to Trash" }); onDeleted(); } }]} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Kind"><Select className="w-full" value={n.kind} onChange={(e) => save({ kind: e.target.value })}><option value="meeting">Meeting</option><option value="general">Note</option></Select></Field>
        <Field label="When"><Input type="datetime-local" value={held ? `${held.date}T${held.time}` : ""} onChange={(e) => save({ held_at: e.target.value ? fromZoned(e.target.value.slice(0, 10), e.target.value.slice(11, 16), tz) : null })} /></Field>
        <Field label="Space"><Select className="w-full" value={n.space_id ?? ""} onChange={(e) => save({ space_id: e.target.value || null })}><option value="">None</option>{data.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
      </div>
      {n.kind === "meeting" ? (
        <Field label="Attendees" hint={n.attendee_ids.length ? <Link className="text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" href={`/prep?note=${n.id}`}>Prep sheet</Link> : undefined}>
          <div className="flex flex-wrap gap-1">
            {data.people.map((p) => {
              const on = n.attendee_ids.includes(p.id);
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => save({ attendee_ids: on ? n.attendee_ids.filter((x) => x !== p.id) : [...n.attendee_ids, p.id] })}
                  className={cx("min-h-11 rounded-full px-4 text-sm font-semibold", on ? "bg-brand-soft text-brand" : "bg-surface-2")}>{p.name}</button>
              );
            })}
            {!data.people.length ? <span className="text-sm muted">Add people on the People page.</span> : null}
          </div>
        </Field>
      ) : null}
      {n.kind === "meeting" ? (
        <div className="flex items-center gap-2 text-base">
          <span className="muted">Template</span>
          <Select aria-label="Meeting template" value="" onChange={(e) => {
            const tpl = MEETING_TEMPLATES[e.target.value];
            if (!tpl) return;
            const nextBody = body.trim() ? `${body.trimEnd()}\n\n${tpl.body}` : tpl.body;
            const nextAgenda = agenda.trim() ? agenda : tpl.agenda;
            setBody(nextBody); setAgenda(nextAgenda);
            void save({ body: nextBody, agenda: nextAgenda || null, ...(n.title === "Meeting" ? { title: e.target.value } : {}) });
          }}>
            <option value="">Insert…</option>
            {Object.keys(MEETING_TEMPLATES).map((k) => <option key={k} value={k}>{k}</option>)}
          </Select>
        </div>
      ) : null}
      {n.kind === "meeting" ? <Field label="Agenda"><Textarea rows={3} value={agenda} onChange={(e) => setAgenda(e.target.value)} onBlur={() => agenda !== (n.agenda ?? "") && save({ agenda: agenda || null })} /></Field> : null}
      <Field label="Notes"><Textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} onBlur={() => body !== n.body && save({ body })} placeholder="- Asha will send the deck by Friday&#10;- Decided: launch moves to March&#10;- I'll review the pricing sheet" /></Field>
      <Attachments entityType="note" entityId={n.id} />
      {lines.length ? (
        <details>
          <summary className="cursor-pointer text-base font-bold tracking-tight">Turn lines into items</summary>
          <ul className="mt-2 space-y-1">
            {lines.map((l, i) => (
              <li key={i} className="flex items-center gap-2 text-base">
                <span className="min-w-0 flex-1 break-words">{l}</span>
                <Menu label={<Icon name="arrow-right" />} ariaLabel="Turn into" items={[
                  { label: "Task", onClick: () => lineTo(l, "task") },
                  { label: "I owe this", onClick: () => lineTo(l, "owe") },
                  { label: "Someone owes me this", onClick: () => lineTo(l, "owed") },
                  { label: "Decision", onClick: () => lineTo(l, "decision") },
                ]} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
