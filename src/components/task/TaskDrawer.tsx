"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { useTaskActions } from "@/lib/data/actions";
import { children as kidsOf, statusesOf, tzOf, linkedTo } from "@/lib/data/select";
import { dueToIso, formatDate, toZoned, fromZoned } from "@/lib/dates";
import { RULE_PRESETS, describeRule, isValidRule } from "@/lib/recurrence";
import { rankBetween } from "@/lib/rank";
import { ITEM_TYPES, ITEM_TYPE_LABEL } from "@/lib/methodology";
import { CATEGORIES, CATEGORY_LABEL, PRIORITIES, type HistoryRow, type Task } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { Badge, Button, Drawer, Field, Input, Menu, Select, Textarea, InlineText } from "../ui";
import { TaskLine } from "./TaskRow";

/** The task editor (FR-TSK-1..12): every field, sub-tasks, links, recurrence, history and sync status. */
export function TaskDrawer() {
  const { taskId, openTask, openAi } = useUi();
  const { data, apply } = useStore();
  const t = data.tasks.find((x) => x.id === taskId);
  const close = () => openTask(null);
  if (!taskId) return null;
  if (!t) {
    return <Drawer open onClose={close} title="Task"><p className="text-sm muted">This task is not here any more (deleted, or still loading).</p></Drawer>;
  }
  return (
    <Drawer open onClose={close} title={
      <div className="flex items-center gap-2">
        <span className="truncate">{t.title}</span>
        <Menu label="✨ AI" items={[
          { label: "Break into sub-tasks", onClick: () => openAi({ action: "task_breakdown", focus: { entity: "task", id: t.id } }) },
          { label: "Sharpen title, estimate and priority", onClick: () => openAi({ action: "task_improve", focus: { entity: "task", id: t.id } }) },
          { label: "Why did this change?", onClick: () => openAi({ action: "history_explain", focus: { entity: "task", id: t.id } }) },
        ]} />
      </div>
    }>
      <TaskEditor t={t} apply={apply} />
    </Drawer>
  );
}

function TaskEditor({ t, apply }: { t: Task; apply: ReturnType<typeof useStore>["apply"] }) {
  const { data } = useStore();
  const { update, remove } = useTaskActions();
  const { openTask } = useUi();
  const tz = tzOf(data);
  const statuses = statusesOf(data, t.space_id);
  const save = (fields: Record<string, unknown>, label?: string) => update(t, fields, label ?? "Saved");
  const due = t.due_at ? toZoned(t.due_at, tz) : null;
  const rem = t.reminder_at ? toZoned(t.reminder_at, tz) : null;
  const kids = kidsOf(data, t.id).filter((k) => !k.deleted_at);
  const sprints = data.sprints.filter((s) => s.space_id === t.space_id && s.status !== "closed");
  const deliverables = data.deliverables.filter((d) => d.space_id === t.space_id);
  const parents = data.tasks.filter((x) => x.space_id === t.space_id && x.id !== t.id && !x.deleted_at && (x.item_type === "epic" || x.item_type === "story" || !x.parent_task_id)).slice(0, 300);
  const link = data.tmLinks.find((l) => l.pm_task_id === t.id);
  const [newKid, setNewKid] = useState("");
  const [tags, setTags] = useState(t.tags.join(", "));
  const [notes, setNotes] = useState(t.notes ?? "");
  const [customRule, setCustomRule] = useState("");
  useEffect(() => { setTags(t.tags.join(", ")); setNotes(t.notes ?? ""); }, [t.id, t.tags, t.notes]);

  const addKid = async () => {
    const title = newKid.trim();
    if (!title) return;
    setNewKid("");
    const last = kids.at(-1);
    await apply([{ op: "create", entity: "task", fields: {
      title, parent_task_id: t.id, space_id: t.space_id, item_type: "subtask", priority: t.priority,
      status_id: statuses.find((s) => s.category === "todo")?.id ?? null, sprint_id: t.sprint_id, rank: rankBetween(last?.rank, null),
    } }], { label: "Sub-task added" });
  };

  return (
    <div className="space-y-4">
      <InlineText value={t.title} ariaLabel="Title" className="text-lg font-semibold" onSave={(v) => v && save({ title: v })} />
      {t.evidence ? <p className="border-l-2 border-brand-500 pl-2 text-xs italic muted">“{t.evidence}”</p> : null}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Status">
          {statuses.length ? (
            <Select className="w-full" value={t.status_id ?? ""} onChange={(e) => save({ status_id: e.target.value })}>
              {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          ) : (
            <Select className="w-full" value={t.category} onChange={(e) => save({ category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Priority">
          <Select className="w-full" value={t.priority} onChange={(e) => save({ priority: e.target.value })}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p} · {data.profile?.priority_labels?.[p] ?? ""}</option>)}
          </Select>
        </Field>
        <Field label="Space">
          <Select className="w-full" value={t.space_id ?? ""} onChange={(e) => {
            const sid = e.target.value || null;
            const st = sid ? statusesOf(data, sid) : [];
            save({ space_id: sid, status_id: (st.find((s) => s.category === t.category) ?? st[0])?.id ?? null, sprint_id: null, deliverable_id: null, phase_id: null }, "Moved");
          }}>
            <option value="">Inbox (no space)</option>
            {data.spaces.filter((s) => !s.archived_at).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Type">
          <Select className="w-full" value={t.item_type} onChange={(e) => save({ item_type: e.target.value })}>
            {ITEM_TYPES.map((i) => <option key={i} value={i}>{ITEM_TYPE_LABEL[i]}</option>)}
          </Select>
        </Field>
        <Field label="Due date">
          <div className="flex gap-1">
            <Input type="date" value={due?.date ?? ""} onChange={(e) => {
              if (!e.target.value) save({ due_at: null, due_has_time: false });
              else save(dueToIso(e.target.value, t.due_has_time ? due?.time ?? null : null, tz));
            }} />
            <Input type="time" aria-label="Due time" className="w-28" value={t.due_has_time ? due?.time ?? "" : ""} disabled={!due} onChange={(e) => {
              if (due) save(dueToIso(due.date, e.target.value || null, tz));
            }} />
          </div>
        </Field>
        <Field label="Reminder">
          <Input type="datetime-local" value={rem ? `${rem.date}T${rem.time}` : ""} onChange={(e) => {
            const v = e.target.value;
            save({ reminder_at: v ? fromZoned(v.slice(0, 10), v.slice(11, 16), tz) : null });
          }} />
        </Field>
        <Field label="Estimate (minutes)">
          <Input type="number" min={0} defaultValue={t.estimate_min ?? ""} key={`e${t.estimate_min}`} onBlur={(e) => {
            const v = e.target.value === "" ? null : Number(e.target.value);
            if (v !== t.estimate_min) save({ estimate_min: v });
          }} />
        </Field>
        <Field label="Story points">
          <Select className="w-full" value={t.story_points ?? ""} onChange={(e) => save({ story_points: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">—</option>
            {[0, 1, 2, 3, 5, 8, 13, 21].map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
        </Field>
        {t.space_id ? (
          <>
            <Field label="Sprint">
              <Select className="w-full" value={t.sprint_id ?? ""} onChange={(e) => save({ sprint_id: e.target.value || null })}>
                <option value="">Backlog</option>
                {sprints.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === "active" ? " (active)" : ""}</option>)}
              </Select>
            </Field>
            <Field label="Deliverable">
              <Select className="w-full" value={t.deliverable_id ?? ""} onChange={(e) => save({ deliverable_id: e.target.value || null })}>
                <option value="">—</option>
                {deliverables.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </Field>
            <Field label="Parent">
              <Select className="w-full" value={t.parent_task_id ?? ""} onChange={(e) => save({ parent_task_id: e.target.value || null })}>
                <option value="">—</option>
                {parents.map((p) => <option key={p.id} value={p.id}>{p.item_type === "epic" ? "Epic: " : ""}{p.title}</option>)}
              </Select>
            </Field>
          </>
        ) : null}
        <Field label="Assignee">
          <Select className="w-full" value={t.assignee_person_id ?? ""} onChange={(e) => save({ assignee_person_id: e.target.value || null })}>
            <option value="">Me</option>
            {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
      </div>

      <fieldset className="rounded-lg border line p-3">
        <legend className="px-1 text-xs font-medium muted">Waiting on someone</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Person">
            <Select className="w-full" value={t.waiting_person_id ?? ""} onChange={(e) => {
              const pid = e.target.value || null;
              const fields: Record<string, unknown> = { waiting_person_id: pid };
              if (pid && t.category !== "waiting") {
                const w = statuses.find((s) => s.category === "waiting");
                if (w) fields.status_id = w.id; else fields.category = "waiting";
              }
              save(fields);
            }}>
              <option value="">—</option>
              {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Chase on">
            <Input type="date" value={t.chase_on ?? ""} onChange={(e) => save({ chase_on: e.target.value || null })} />
          </Field>
          <Field label="For what" className="col-span-2">
            <Input defaultValue={t.waiting_reason ?? ""} key={`w${t.waiting_reason}`} onBlur={(e) => e.target.value !== (t.waiting_reason ?? "") && save({ waiting_reason: e.target.value || null })} />
          </Field>
        </div>
      </fieldset>

      <Field label="Repeats" hint={t.recurrence_rule ? `${describeRule(t.recurrence_rule)}. The next one is made when this is done.` : undefined}>
        <div className="flex gap-2">
          <Select className="flex-1" value={RULE_PRESETS.some((p) => p.rule === t.recurrence_rule) ? t.recurrence_rule ?? "" : "custom"} onChange={(e) => {
            if (e.target.value !== "custom") save({ recurrence_rule: e.target.value || null });
          }}>
            {RULE_PRESETS.map((p) => <option key={p.label} value={p.rule ?? ""}>{p.label}</option>)}
            <option value="custom">Custom…</option>
          </Select>
          <Input className="w-40" placeholder="CUSTOM:3d or AFTER:14d" value={customRule} onChange={(e) => setCustomRule(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === "Enter" && isValidRule(customRule)) { save({ recurrence_rule: customRule }); setCustomRule(""); } }} />
        </div>
      </Field>

      <Field label="Tags" hint="Comma separated">
        <Input value={tags} onChange={(e) => setTags(e.target.value)} onBlur={() => {
          const next = tags.split(",").map((x) => x.trim()).filter(Boolean);
          if (next.join(",") !== t.tags.join(",")) save({ tags: next });
        }} />
      </Field>

      <Field label="Notes">
        <Textarea rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (t.notes ?? "") && save({ notes: notes || null })} />
      </Field>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase muted">Sub-tasks</h3>
        {kids.map((k) => <TaskLine key={k.id} t={k} showSpace={false} />)}
        {t.parent_task_id === null || t.item_type !== "subtask" ? (
          <div className="mt-1 flex gap-2">
            <Input placeholder="Add a sub-task" value={newKid} onChange={(e) => setNewKid(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addKid()} />
            <Button onClick={addKid}>Add</Button>
          </div>
        ) : null}
      </section>

      <Links t={t} />

      <section className="rounded-lg border line p-3 text-sm">
        <h3 className="mb-1 text-xs font-semibold uppercase muted">TaskMind</h3>
        {link && link.state !== "unlinked" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{link.state === "pending" ? "Waiting for the phone" : link.state === "paused" ? "Paused" : "Linked"}</Badge>
            <span className="text-xs muted">Changes here reach the phone at its next sync, and back.</span>
            <Button size="sm" onClick={async () => { const { error } = await supabase.rpc("pm_tm_resync", { p_task: t.id }); if (!error) void 0; }}>Send again</Button>
            <Button size="sm" tone="ghost" onClick={() => supabase.rpc("pm_tm_unlink", { p_task: t.id })}>Unlink</Button>
          </div>
        ) : (
          <p className="text-xs muted">
            {t.space_id && data.spaces.find((s) => s.id === t.space_id)?.tm_sync === false
              ? "This space does not sync with TaskMind."
              : "Not linked. New tasks in syncing spaces are offered to TaskMind automatically."}
          </p>
        )}
      </section>

      <History id={t.id} />

      <div className="flex justify-between border-t line pt-3 text-xs muted">
        <span>Made {formatDate(t.created_at.slice(0, 10))} · {t.source_type === "pm" ? "here" : `from ${t.source_type}`}{t.reschedule_count ? ` · rescheduled ${t.reschedule_count}×` : ""}</span>
        <Button tone="danger" size="sm" onClick={async () => { await remove(t); openTask(null); }}>Delete</Button>
      </div>
    </div>
  );
}

function Links({ t }: { t: Task }) {
  const { data, apply } = useStore();
  const { openTask } = useUi();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"blocks" | "relates">("blocks");
  const links = linkedTo(data, t.id);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return data.tasks.filter((x) => x.id !== t.id && !x.deleted_at && x.title.toLowerCase().includes(s)).slice(0, 6);
  }, [q, data.tasks, t.id]);
  const name = (type: string, id: string) =>
    type === "task" ? data.tasks.find((x) => x.id === id)?.title
      : type === "commitment" ? data.commitments.find((x) => x.id === id)?.what
        : type === "deliverable" ? data.deliverables.find((x) => x.id === id)?.name : id;
  return (
    <section>
      <h3 className="mb-1 text-xs font-semibold uppercase muted">Links</h3>
      <ul className="space-y-1 text-sm">
        {links.map((l) => (
          <li key={l.linkId} className="flex items-center gap-2">
            <Badge>{l.kind === "blocks" ? (data.links.find((x) => x.id === l.linkId)?.from_id === t.id ? "blocks" : "blocked by") : l.kind}</Badge>
            <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => l.otherType === "task" && openTask(l.otherId)}>{name(l.otherType, l.otherId) ?? "(deleted)"}</button>
            <button type="button" aria-label="Remove link" className="text-xs muted" onClick={() => apply([{ op: "delete", entity: "link", id: l.linkId }], { label: "Link removed" })}>✕</button>
          </li>
        ))}
      </ul>
      <div className="mt-1 flex gap-2">
        <Select value={kind} onChange={(e) => setKind(e.target.value as "blocks" | "relates")}>
          <option value="blocks">Blocks</option>
          <option value="relates">Relates to</option>
        </Select>
        <div className="relative flex-1">
          <Input placeholder="Find a task to link" value={q} onChange={(e) => setQ(e.target.value)} />
          {matches.length ? (
            <ul className="absolute z-10 mt-1 w-full rounded-lg border line bg-[var(--panel)] py-1 shadow">
              {matches.map((m) => (
                <li key={m.id}>
                  <button type="button" className="block w-full truncate px-3 py-1 text-left text-sm hover:bg-black/5" onClick={async () => {
                    setQ("");
                    await apply([{ op: "create", entity: "link", fields: { from_type: "task", from_id: t.id, to_type: "task", to_id: m.id, kind } }], { label: "Linked" });
                  }}>{m.title}</button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </section>
  );
}

const ACTOR: Record<string, string> = { user: "You", ai: "AI", import: "Import", rule: "Rule", taskmind: "TaskMind" };

export function History({ id }: { id: string }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    supabase.from("pm_history").select("*").eq("entity_id", id).order("at", { ascending: false }).limit(50)
      .then(({ data }) => setRows((data ?? []) as HistoryRow[]));
  }, [id, open]);
  return (
    <details onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-xs font-semibold uppercase muted">History</summary>
      {!rows ? null : !rows.length ? <p className="mt-1 text-xs muted">No history yet.</p> : (
        <ul className="mt-2 space-y-1 text-xs">
          {rows.map((r) => (
            <li key={r.id} className="flex gap-2">
              <span className="w-28 shrink-0 muted">{new Date(r.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</span>
              <span className="w-16 shrink-0 font-medium">{ACTOR[r.actor] ?? r.actor}</span>
              <span className="min-w-0 break-words">
                {r.action === "conflict_lost" ? "Lost a same-time edit: " : r.action === "create" ? "Created" : r.action === "delete" ? "Deleted" : r.action === "restore" ? "Restored" : ""}
                {r.action !== "create" ? Object.entries(r.changes ?? {}).filter(([k]) => !["updated_at", "row_version", "last_touched_at"].includes(k)).map(([k, v]) => {
                  const short = (x: unknown) => { const j = JSON.stringify(x); return j && j.length > 60 ? j.slice(0, 60) + "…" : j; };
                  return Array.isArray(v) && v.length === 2 ? `${k.replace(/_/g, " ")}: ${short(v[0])} → ${short(v[1])}` : `${k.replace(/_/g, " ")}: ${short(v)}`;
                }).join("; ") : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
