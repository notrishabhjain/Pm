"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { useTaskActions } from "@/lib/data/actions";
import { categoryFields, children as kidsOf, domainOf, kindOf, statusesOf, tzOf } from "@/lib/data/select";
import { useAiReady, useEnrichNow } from "@/lib/data/enrich";
import { LIST_LABEL, listOf, type TaskListId } from "@/lib/taskLists";
import { needsTidy, tidyTitle } from "@/lib/tidyTitle";
import { LOOKS_DONE, looksDone, looksDoneQuote } from "@/lib/followUp";
import { Attachments } from "../Attachments";
import { dueToIso, formatDate, toZoned, fromZoned, fmtStamp, todayIn } from "@/lib/dates";
import { RULE_PRESETS, describeRule, isValidRule } from "@/lib/recurrence";
import { rankBetween } from "@/lib/rank";
import { ITEM_TYPES, ITEM_TYPE_LABEL } from "@/lib/methodology";
import { CATEGORIES, CATEGORY_LABEL, KIND_LABEL, KINDS, PRIORITIES, type Task, type WorkKind } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { Badge, Button, Drawer, Field, Input, Menu, Select, Textarea, InlineText } from "../ui";
import { TaskLine } from "./TaskRow";
import { CustomFields, History, Links, TimeBlock } from "./TaskDrawerParts";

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
          { label: "Fill in details and classify", onClick: () => openAi({ action: "task_enrich", focus: { entity: "task", id: t.id } }) },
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
  const { openTask, openFollowUp } = useUi();
  const { complete } = useTaskActions();
  const tz = tzOf(data);
  const statuses = statusesOf(data, t.space_id);
  const save = (fields: Record<string, unknown>, label?: string) => update(t, fields, label ?? "Saved");
  const due = t.due_at ? toZoned(t.due_at, tz) : null;
  const rem = t.reminder_at ? toZoned(t.reminder_at, tz) : null;
  const kids = kidsOf(data, t.id).filter((k) => !k.deleted_at);
  const sprints = data.sprints.filter((s) => s.space_id === t.space_id && s.status !== "closed" && s.kind !== "cooldown");
  const bets = data.bets.filter((b) => b.space_id === t.space_id && (b.status !== "dropped" || b.id === t.bet_id));
  const krs = data.keyResults.flatMap((k) => {
    const o = data.objectives.find((x) => x.id === k.objective_id);
    if (!o || ((o.status === "closed" || k.measure !== "tasks") && k.id !== t.key_result_id)) return [];
    if (o.space_id && o.space_id !== t.space_id && k.id !== t.key_result_id) return [];
    return [{ id: k.id, title: k.title, objective: o.title }];
  });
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

  const ownNames = [data.profile?.display_name ?? ""].filter(Boolean);
  const listNow = listOf(t, tz);
  const setList = (l: TaskListId) => {
    const reopen = t.category === "waiting" || t.category === "done" || t.category === "dropped";
    const base = { tm_inbox: false };
    if (l === "active") save({ ...base, later_at: null, ...(reopen ? categoryFields(data, t, "todo") : {}) }, "Back to active");
    else if (l === "waiting") save({ ...base, later_at: null, ...categoryFields(data, t, "waiting") }, "Waiting");
    else if (l === "later") save({ ...base, later_at: new Date().toISOString(), ...(reopen ? categoryFields(data, t, "todo") : {}) }, "Kept for later");
  };
  const today = todayIn(tz);
  const kindLabel = (k: WorkKind) => KIND_LABEL[k] + (t.kind_source === "ai" && k === kindOf(t) ? " (set by AI)" : "");
  const area = t.space_id ? data.spaces.find((x) => x.id === t.space_id) : null;
  const enrichNow = useEnrichNow();
  const aiReady = useAiReady();
  const [filling, setFilling] = useState(false);
  const { toast } = useStore();
  const fill = async () => {
    setFilling(true);
    const r = await enrichNow([t.id], { force: true });
    setFilling(false);
    if (r.error) toast({ text: r.error, tone: "error" });
    else if (!r.filled) toast({ text: "Nothing more to add: it already has what its words say.", tone: "ok" });
  };

  return (
    <div className="space-y-4">
      <InlineText value={t.title} ariaLabel="Title" className="text-lg font-semibold" onSave={(v) => v && save({ title: v })} />
      {needsTidy(t.title, ownNames) ? (
        <div className="flex flex-wrap items-center gap-2 text-xs muted">
          <span>Tidier heading:</span>
          <strong className="min-w-0 font-medium text-[var(--ink)]">{tidyTitle(t.title, 80, ownNames).title}</strong>
          <Button size="sm" onClick={() => save({ title: tidyTitle(t.title, 80, ownNames).title, ...(!(t.notes ?? "").trim() ? { notes: t.title } : {}) }, "Heading tidied")}>Use it</Button>
        </div>
      ) : null}
      {t.tm_inbox ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
          <span className="min-w-0 flex-1">New from TaskMind, waiting for your decision.</span>
          <Button size="sm" tone="primary" onClick={() => save({ tm_inbox: false, planned_for: today, focus_on: today }, "On today's list")}>Today</Button>
          <Button size="sm" onClick={() => setList("later")}>Later</Button>
          <Button size="sm" onClick={() => save({ tm_inbox: false }, "Kept")}>Keep</Button>
        </div>
      ) : null}
      {looksDone([t]).length ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm dark:border-emerald-800 dark:bg-emerald-950/30">
          <span className="min-w-0 flex-1">Is this done? {looksDoneQuote(t.notes) ? <span className="block text-xs italic muted">{looksDoneQuote(t.notes)}</span> : null}</span>
          <Button size="sm" tone="primary" onClick={() => complete(t)}>Yes, done</Button>
          <Button size="sm" onClick={() => save({ tags: t.tags.filter((x) => x !== LOOKS_DONE) }, "Still open")}>Not yet</Button>
        </div>
      ) : null}
      {!t.tm_inbox && (t.category === "waiting" || (t.tags.includes("promised") && t.category !== "done" && t.category !== "dropped")) ? (
        <Button size="sm" onClick={() => openFollowUp({ task: t.id })}>{t.category === "waiting" ? "Follow up" : "Let them know"}</Button>
      ) : null}
      {t.evidence ? (
        <p className="border-l-2 border-brand-500 pl-2 text-xs italic muted">
          “{t.evidence}”{t.source_label ? <span className="not-italic"> · {t.source_label}</span> : null}
        </p>
      ) : null}

      <section aria-label="Description" className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase muted">Description</h3>
          {aiReady.data?.hasKey ? (
            <Button size="sm" tone="ghost" disabled={filling} onClick={fill}>{filling ? "Filling in…" : "✨ Fill in details"}</Button>
          ) : null}
        </div>
        <Textarea rows={4} value={notes} placeholder="What is this, why does it matter, and what is the next step?"
          onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (t.notes ?? "") && save({ notes: notes || null })} />
        {t.ai_enriched_at ? <p className="text-[11px] muted">✨ Details filled in by AI on {fmtStamp(t.ai_enriched_at)}. Edit anything; it is yours now.</p> : null}
      </section>

      <section aria-label="Classification" className="rounded-lg border line p-3">
        <h3 className="mb-2 text-xs font-semibold uppercase muted">Where it stands</h3>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2" role="group" aria-label="List">
            <div className="mb-1 text-xs font-medium muted">List</div>
            <div className="inline-flex overflow-hidden rounded-lg border line text-sm">
              {(["active", "waiting", "later"] as TaskListId[]).map((l) => (
                <button key={l} type="button" aria-pressed={listNow === l} onClick={() => listNow !== l && setList(l)}
                  className={`px-3 py-1.5 ${listNow === l ? "bg-brand-600 font-medium text-white" : "hover:bg-black/5 dark:hover:bg-white/5"}`}>{LIST_LABEL[l]}</button>
              ))}
            </div>
            <p className="mt-1 text-[11px] muted">
              {listNow === "confirm" ? "Decide it with the buttons above." : listNow === "done" ? "Finished. Pick a list to reopen it." : listNow === "later" ? "Out of Today until you plan it or it falls due." : listNow === "waiting" ? "With somebody else. It comes back to you when you move it." : "Yours to do."}
            </p>
          </div>
          <Field label="Type" hint={t.kind_source === "user" ? "Set by you." : t.kind_source === "ai" ? "Set by AI from the details." : "Worked out from the words. Change it if it is wrong."}>
            <Select className="w-full" value={t.kind_source === "auto" ? "auto" : kindOf(t)} onChange={(e) => {
              const v = e.target.value;
              if (v === "auto") save({ kind_source: "auto" }, "Back to automatic");
              else save({ work_kind: v, kind_source: "user" }, "Type changed");
            }}>
              <option value="auto">Automatic{t.kind_source === "auto" ? ` (${KIND_LABEL[kindOf(t)]})` : ""}</option>
              {KINDS.map((k: WorkKind) => <option key={k} value={k}>{kindLabel(k)}</option>)}
            </Select>
          </Field>
          <Field label="Project or area" hint={area ? (domainOf(area) === "personal" ? "Personal" : "Work") : undefined}>
            <Select className="w-full" value={t.space_id ?? ""} onChange={(e) => {
              const sid = e.target.value || null;
              const st = sid ? statusesOf(data, sid) : [];
              save({ space_id: sid, status_id: (st.find((s) => s.category === t.category) ?? st[0])?.id ?? null, sprint_id: null, deliverable_id: null, phase_id: null }, "Moved");
            }}>
              <option value="">None (unfiled)</option>
              {data.spaces.filter((s) => !s.archived_at).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select className="w-full" value={t.priority} onChange={(e) => save({ priority: e.target.value })}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p} · {data.profile?.priority_labels?.[p] ?? ""}</option>)}
            </Select>
          </Field>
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
          <Field label="Due date" className="col-span-2 sm:col-span-1">
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-1">
              <Input type="date" className="min-w-0" value={due?.date ?? ""} onChange={(e) => {
                if (!e.target.value) save({ due_at: null, due_has_time: false });
                else save(dueToIso(e.target.value, t.due_has_time ? due?.time ?? null : null, tz));
              }} />
              <Input type="time" aria-label="Due time" className="min-w-0" value={t.due_has_time ? due?.time ?? "" : ""} disabled={!due} onChange={(e) => {
                if (due) save(dueToIso(due.date, e.target.value || null, tz));
              }} />
            </div>
          </Field>
          <Field label="Who" className="col-span-2 sm:col-span-1">
            <Select className="w-full" value={t.assignee_person_id ?? ""} onChange={(e) => save({ assignee_person_id: e.target.value || null })}>
              <option value="">Me</option>
              {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        </div>
      </section>

      <details className="rounded-lg border line p-3">
        <summary className="cursor-pointer text-xs font-semibold uppercase muted">Planning, repeats, tags and more</summary>
        <div className="mt-3 space-y-4">
          <div className="grid grid-cols-2 gap-3">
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
            <Field label="Structure" hint="Where it sits in a plan: epic, story, sub-task">
              <Select className="w-full" value={t.item_type} onChange={(e) => save({ item_type: e.target.value })}>
                {ITEM_TYPES.map((i) => <option key={i} value={i}>{ITEM_TYPE_LABEL[i]}</option>)}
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
                {bets.length || t.bet_id ? (
                  <Field label="Bet">
                    <Select className="w-full" value={t.bet_id ?? ""} onChange={(e) => save({ bet_id: e.target.value || null })}>
                      <option value="">—</option>
                      {bets.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
                    </Select>
                  </Field>
                ) : null}
              </>
            ) : null}
            {krs.length || t.key_result_id ? (
              <Field label="Key result">
                <Select className="w-full" value={t.key_result_id ?? ""} onChange={(e) => save({ key_result_id: e.target.value || null })}>
                  <option value="">—</option>
                  {krs.map((k) => <option key={k.id} value={k.id}>{k.objective}: {k.title}</option>)}
                </Select>
              </Field>
            ) : null}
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

          <CustomFields t={t} save={save} />

          <TimeBlock t={t} save={save} tz={tz} />

          <Field label="Tags" hint="Comma separated">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} onBlur={() => {
              const next = tags.split(",").map((x) => x.trim()).filter(Boolean);
              if (next.join(",") !== t.tags.join(",")) save({ tags: next });
            }} />
          </Field>
        </div>
      </details>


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

      <Attachments entityType="task" entityId={t.id} />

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
