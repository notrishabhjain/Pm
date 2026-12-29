"use client";

import { useDraggable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { ReactNode } from "react";
import { formatDue, todayIn } from "@/lib/dates";
import { onDay } from "@/lib/today";
import { useData } from "@/lib/data/store";
import { domainOf, isTaskOverdue, itemTitle, kindOf, openItemTest, personName, tzOf } from "@/lib/data/select";
import { listOf } from "@/lib/taskLists";
import { detailLine, statusNote } from "@/lib/taskDisplay";
import { needsFollowUp, promiseOf } from "@/lib/followUp";
import { blockersOf } from "@/lib/deps";
import { useTaskActions } from "@/lib/data/actions";
import type { Task } from "@/lib/types";
import { describeRule } from "@/lib/recurrence";
import { useUi } from "../shell/ui-state";
import { Badge, Button, cx, Icon, KindBadge, PriorityBadge, RowCheck, SpaceDot } from "../ui";

/**
 * One task as a row. The title is never cut: a long heading wraps onto a second
 * line rather than ending in "…". [full] also shows the whole description,
 * for lists where each item is read and decided on (new from the phone).
 */
export function TaskLine({ t, showSpace = true, extra, handle, handleOnPhone = true, compact, full, select }: {
  t: Task; showSpace?: boolean; extra?: ReactNode; handle?: ReactNode;
  /** false when there is nothing to drop the row on, on a phone: the grip is then left out there */
  handleOnPhone?: boolean; compact?: boolean; full?: boolean;
  /** while choosing several tasks: the row's one checkbox chooses it instead of completing it */
  select?: { on: boolean; toggle: () => void };
}) {
  const data = useData();
  const { openTask, openFollowUp } = useUi();
  const { complete } = useTaskActions();
  const tz = tzOf(data);
  const overdue = isTaskOverdue(t, tz);
  const done = t.category === "done" || t.category === "dropped";
  const kids = data.tasks.filter((x) => x.parent_task_id === t.id && !x.deleted_at);
  const blockers = done ? [] : blockersOf(t.id, data.links, openItemTest(data));
  const tm = data.tmLinks.find((l) => l.pm_task_id === t.id);
  if (compact) {
    // narrow columns (week plan): the title wraps; only priority and estimate show
    return (
      <div className="group flex items-start gap-1 rounded-md px-1 py-1 hover:bg-surface-2">
        {handle}
        <button type="button" className="min-h-11 min-w-0 flex-1 text-left text-sm font-semibold leading-snug" onClick={() => openTask(t.id)}>
          <span className={cx("block break-words", done && "line-through muted", overdue && "text-bad")}>{t.title}</span>
          <span className="font-normal muted">{t.priority}{t.estimate_min ? ` · ${t.estimate_min}m` : ""}{blockers.length ? " · blocked" : ""}</span>
        </button>
        {extra}
      </div>
    );
  }
  const area = t.space_id ? data.spaces.find((x) => x.id === t.space_id) : null;
  const detail = detailLine(t, t.waiting_person_id ? personName(data, t.waiting_person_id) : null, t.from_person_id ? personName(data, t.from_person_id) : null);
  const chase = t.category === "waiting" && needsFollowUp(t, promiseOf(t.id, data.commitments, data.links)?.nudged_at, tz);
  const list = listOf(t, tz);
  const planned = onDay(t, todayIn(tz));
  const status = list === "later" ? "Later" : list === "confirm" ? "New · to decide"
    : [planned ? "Today" : null, statusNote(t, data.statuses.find((x) => x.id === t.status_id)?.name)].filter(Boolean).join(" · ");
  return (
    <div className="@container"><div className="group flex flex-wrap items-start gap-x-3 gap-y-1 rounded-md px-2 py-3 hover:bg-surface-2 @lg:flex-nowrap">
      {handle}
      {select ? (
        <RowCheck label={`Select ${t.title}`} checked={select.on} onChange={select.toggle} />
      ) : (
        <RowCheck label={done ? `Reopen ${t.title}` : `Complete ${t.title}`} checked={t.category === "done"} onChange={() => complete(t)} />
      )}
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => (select ? select.toggle() : openTask(t.id))}>
        <span className={cx("block whitespace-normal break-words text-base font-semibold leading-snug", done && "line-through muted")}>
          {t.item_type !== "task" && t.item_type !== "subtask" ? <span className="mr-1 text-sm font-semibold capitalize muted">{t.item_type}</span> : null}
          {t.title}
        </span>
        <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm muted">
          <KindBadge k={kindOf(t)} by={t.kind_source} plain />
          {showSpace ? (
            <span className="inline-flex items-center gap-1" title={area ? `${area.name} · ${domainOf(area) === "personal" ? "Personal" : "Work"}` : "Not filed in a project or area yet"}>
              <SpaceDot colour={area?.colour} square={area?.kind === "project"} />{area ? area.name : "Unfiled"}
            </span>
          ) : null}
          {status ? <span className="font-semibold">{status}</span> : null}
          {detail && !full ? <span className="min-w-0 max-w-full break-words @lg:max-w-[46ch]" title={detail}>{detail}</span> : null}
        </span>
        {full && (t.notes || t.evidence) ? (
          <span className="mt-1 block space-y-1 text-sm">
            {t.notes ? <span className="block whitespace-pre-wrap break-words text-ink">{t.notes}</span> : null}
            {t.evidence ? <span className="block whitespace-pre-wrap break-words border-l-2 border-brand pl-2 italic muted">“{t.evidence}”</span> : null}
          </span>
        ) : null}
      </button>
      {/* in a narrow column the dates and badges drop under the title, so the title keeps the full width */}
      <div className={cx("flex shrink-0 items-center gap-2 @max-lg:basis-full @max-lg:flex-wrap", handle && handleOnPhone ? "@max-lg:pl-[5.25rem]" : cx("@max-lg:pl-12", !!handle && "sm:@max-lg:pl-[5.25rem]"))}>
        {extra}
        {chase && !select ? <Button size="sm" onClick={() => openFollowUp({ task: t.id })}>Follow up</Button> : null}
        {kids.length ? <Badge title="Sub-tasks done">{kids.filter((k) => k.category === "done").length}/{kids.length} sub-tasks</Badge> : null}
        {t.recurrence_rule ? <span title={describeRule(t.recurrence_rule) ?? ""} aria-label="Repeats" className="inline-flex text-soft"><Icon name="repeat" className="size-[18px]" /></span> : null}
        {blockers.length ? <Badge title={`Blocked by ${blockers.map((id) => itemTitle(data, id)).join(", ")}`} className="bg-bad-soft text-bad"><Icon name="lock" className="size-4" />Blocked</Badge> : null}
        {tm?.state === "unlinked"
          ? <span title="No longer linked to TaskMind (removed there). Kept here." className="text-sm muted">Unlinked</span>
          : t.source_type === "taskmind" || tm ? (
            <span title={t.source_type === "taskmind" ? `From TaskMind${t.source_label ? ` (${t.source_label})` : ""}; changes sync both ways` : "Synced with TaskMind"}
              aria-label="Synced with TaskMind" className="inline-flex text-soft"><Icon name="smartphone" className="size-[18px]" /></span>
          ) : null}
        {t.story_points != null ? <Badge title="Story points">{t.story_points} pts</Badge> : null}
        {t.due_at ? (
          <span className={cx("whitespace-nowrap text-sm", overdue ? "font-semibold text-bad" : "muted")}>
            {formatDue(t.due_at, t.due_has_time, tz, new Date(), data.profile?.clock24)}
          </span>
        ) : <span className="whitespace-nowrap text-sm muted">No date</span>}
        <PriorityBadge p={t.priority} labels={data.profile?.priority_labels} />
      </div>
    </div></div>
  );
}

const Grip = ({ onPhone, slim, ...p }: Record<string, unknown> & { onPhone?: boolean; slim?: boolean }) => (
  <button type="button" aria-label="Drag to move" className={cx("grid h-11 shrink-0 cursor-grab touch-none place-items-center rounded-full text-faint group-hover:text-ink", slim ? "-ml-1 -mt-2 w-6 max-md:w-11" : "-my-2 -mr-2 w-9 max-sm:w-11", !onPhone && "max-sm:hidden")} {...p}><Icon name="grip-vertical" /></button>
);

/** A row that can be dragged onto a space, sprint, Focus or a board column. */
export function DraggableTaskRow({ t, showSpace, extra, compact, select }: { t: Task; showSpace?: boolean; extra?: ReactNode; compact?: boolean; select?: { on: boolean; toggle: () => void } }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `task:${t.id}`, data: { type: "task", task: t } });
  return (
    <div ref={setNodeRef} className={cx(isDragging && "opacity-40")}>
      <TaskLine t={t} showSpace={showSpace} extra={extra} compact={compact} select={select} handleOnPhone={!!compact} handle={<Grip slim={!!compact} onPhone={!!compact} {...attributes} {...listeners} />} />
    </div>
  );
}

/** A row in a ranked list (Focus, backlog). */
export function SortableTaskRow({ t, showSpace, extra, container }: { t: Task; showSpace?: boolean; extra?: ReactNode; container: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `task:${t.id}`, data: { type: "task", task: t, container } });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cx(isDragging && "opacity-40")}>
      <TaskLine t={t} showSpace={showSpace} extra={extra} handle={<Grip onPhone {...attributes} {...listeners} />} />
    </div>
  );
}
