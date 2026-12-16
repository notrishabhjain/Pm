"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/lib/data/store";
import { isOpenTask, spaceName, tzOf } from "@/lib/data/select";
import { formatDate, formatDue, formatTime, toZoned } from "@/lib/dates";
import { personRecord } from "@/lib/metrics";
import { matchAttendees } from "@/components/Notes";
import { useUi } from "@/components/shell/ui-state";
import { Button, Empty, PageHeader, Select, Spinner } from "@/components/ui";

/**
 * FR-PPL-3, FR-MTG-4: a one-page prep sheet for a meeting or a person. Open
 * promises both ways, tasks waiting on them, sign-offs, and the last notes
 * together. Prints cleanly.
 */
export default function PrepPage() {
  return <Suspense><Prep /></Suspense>;
}

function Prep() {
  const params = useSearchParams();
  const router = useRouter();
  const { data, loading } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const clock24 = data.profile?.clock24;
  const ev = data.events.find((e) => e.id === params.get("event"));
  const note = data.notes.find((n) => n.id === params.get("note")) ?? (ev ? data.notes.find((n) => n.calendar_event_id === ev.id && !n.deleted_at) : undefined);
  const noteEvent = !ev && note?.calendar_event_id ? data.events.find((e) => e.id === note.calendar_event_id) : undefined;
  const event = ev ?? noteEvent;
  const ids = useMemo(() => {
    const s = new Set<string>((params.get("people") ?? "").split(",").filter(Boolean));
    if (event) matchAttendees(event, data.people).forEach((id) => s.add(id));
    note?.attendee_ids.forEach((id) => s.add(id));
    return [...s].filter((id) => data.people.some((p) => p.id === id && !p.deleted_at));
  }, [params, event, note, data.people]);
  const people = ids.map((id) => data.people.find((p) => p.id === id)!);

  if (loading) return <Spinner />;
  const unmatched = event ? event.attendees.filter((a) => !data.people.some((p) => (p.email && p.email.toLowerCase() === a.toLowerCase()) || p.name.toLowerCase() === a.toLowerCase())) : [];
  const title = event?.title ?? note?.title ?? (people.length === 1 ? people[0].name : "Meeting prep");
  const upcoming = data.events.filter((e) => Date.parse(e.ends_at) > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 30);

  return (
    <div className="max-w-4xl">
      <PageHeader title={`Prep: ${title}`}
        sub={event ? `${formatDate(toZoned(event.starts_at, tz).date)}${event.all_day ? "" : ` · ${formatTime(toZoned(event.starts_at, tz).time, clock24)}–${formatTime(toZoned(event.ends_at, tz).time, clock24)}`}${event.location ? ` · ${event.location}` : ""}` : undefined}
        actions={<div className="no-print flex gap-2">
          {people.length === 1 ? <Button onClick={() => openAi({ action: "person_brief", focus: { entity: "person", id: people[0].id } })}>✨ Brief me</Button> : null}
          {event ? <Link href={`/notes?event=${event.id}`} className="inline-flex items-center rounded-lg border line px-3 py-1.5 text-sm hover:bg-black/5">Meeting notes</Link> : null}
          <Button tone="primary" onClick={() => window.print()}>Print</Button>
        </div>} />

      {!event && !note && !people.length ? (
        <div className="no-print space-y-3">
          <Empty>Pick a meeting, or open this from a person or a note.</Empty>
          <Select aria-label="Meeting" value="" onChange={(e) => e.target.value && router.replace(`/prep?event=${e.target.value}`)}>
            <option value="">Choose an upcoming meeting…</option>
            {upcoming.map((e) => <option key={e.id} value={e.id}>{toZoned(e.starts_at, tz).date} {e.all_day ? "" : toZoned(e.starts_at, tz).time} · {e.title}</option>)}
          </Select>
        </div>
      ) : null}

      {note?.agenda ? (
        <section className="mb-5">
          <h2 className="mb-1 text-sm font-semibold">Agenda</h2>
          <p className="whitespace-pre-wrap text-sm">{note.agenda}</p>
        </section>
      ) : null}
      {unmatched.length ? <p className="mb-4 text-xs muted">Not in People: {unmatched.join(", ")}</p> : null}

      {people.map((p) => {
        const owe = data.commitments.filter((c) => c.person_id === p.id && c.direction === "owe" && ["open", "at_risk", "renegotiated"].includes(c.status));
        const owed = data.commitments.filter((c) => c.person_id === p.id && c.direction === "owed" && ["open", "at_risk", "renegotiated"].includes(c.status));
        const waiting = data.tasks.filter((t) => isOpenTask(t) && (t.waiting_person_id === p.id || t.assignee_person_id === p.id));
        const reviews = data.deliverableReviews.filter((r) => r.person_id === p.id && r.status === "pending" && !r.deleted_at);
        const notes = data.notes.filter((n) => n.attendee_ids.includes(p.id) && n.id !== note?.id).sort((a, b) => (b.held_at ?? b.created_at).localeCompare(a.held_at ?? a.created_at)).slice(0, 3);
        const rec = personRecord(data.commitments, p.id);
        const due = (iso: string | null) => (iso ? formatDue(iso, false, tz) : "no date");
        return (
          <section key={p.id} className="mb-6 break-inside-avoid border-t line pt-3">
            <h2 className="text-base font-semibold"><Link href={`/people/${p.id}`} className="hover:underline">{p.name}</Link>
              <span className="ml-2 text-sm font-normal muted">{[p.role, p.organisation].filter(Boolean).join(", ")}</span></h2>
            {rec.enough ? <p className="text-xs muted">Last 90 days: {rec.onTime.length} kept on time, {rec.late.length} late, {rec.broken.length} broken.</p> : null}
            <div className="mt-2 grid gap-4 sm:grid-cols-2">
              <Block title={`I owe ${p.name.split(" ")[0]}`} items={owe.map((c) => `${c.what} · ${due(c.due_at)}${c.slip_count ? ` · slipped ${c.slip_count}×` : ""}`)} />
              <Block title={`${p.name.split(" ")[0]} owes me`} items={owed.map((c) => `${c.what} · ${due(c.due_at)}${c.nudged_at ? ` · nudged ${new Date(c.nudged_at).toLocaleDateString()}` : ""}`)} />
              <Block title="Tasks with them" items={waiting.map((t) => `${t.title}${t.space_id ? ` · ${spaceName(data, t.space_id)}` : ""}`)} />
              <Block title="Waiting for their sign-off" items={reviews.map((r) => {
                const d = data.deliverables.find((x) => x.id === r.deliverable_id);
                return `${d?.name ?? "Deliverable"}${r.review_by ? ` · by ${formatDate(r.review_by)}` : ""}`;
              })} />
            </div>
            {notes.length ? (
              <div className="mt-3">
                <h3 className="text-xs font-semibold uppercase muted">Last time</h3>
                {notes.map((n) => (
                  <div key={n.id} className="mt-1 text-sm">
                    <Link href={`/notes?id=${n.id}`} className="font-medium hover:underline">{n.title}</Link>
                    <span className="ml-2 text-xs muted">{formatDate((n.held_at ?? n.created_at).slice(0, 10))}</span>
                    <p className="line-clamp-3 whitespace-pre-wrap text-xs muted">{n.body.slice(0, 400)}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function Block({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase muted">{title} ({items.length})</h3>
      {items.length ? <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm">{items.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="mt-1 text-xs muted">Nothing open.</p>}
    </div>
  );
}
