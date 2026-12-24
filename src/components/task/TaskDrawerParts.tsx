"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { linkedTo, openItemTest } from "@/lib/data/select";
import { wouldCycle } from "@/lib/deps";
import { parseFieldInput } from "@/lib/customFields";
import { toZoned, fromZoned, fmtStamp } from "@/lib/dates";
import { type HistoryRow, type Task } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { Badge, Button, Field, Input, Select } from "../ui";

/** Links and dependencies (FR-TSK-7): blocks, blocked by, relates; tasks and deliverables. */
export function Links({ t }: { t: Task }) {
  const { data, apply, toast } = useStore();
  const { openTask } = useUi();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"blocks" | "blocked_by" | "relates">("blocked_by");
  const links = linkedTo(data, t.id);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return [
      ...data.tasks.filter((x) => x.id !== t.id && !x.deleted_at && x.title.toLowerCase().includes(s)).slice(0, 6).map((x) => ({ type: "task", id: x.id, label: x.title })),
      ...data.deliverables.filter((d) => !d.deleted_at && d.name.toLowerCase().includes(s)).slice(0, 3).map((d) => ({ type: "deliverable", id: d.id, label: `Deliverable: ${d.name}` })),
    ];
  }, [q, data.tasks, data.deliverables, t.id]);
  const name = (type: string, id: string) =>
    type === "task" ? data.tasks.find((x) => x.id === id)?.title
      : type === "commitment" ? data.commitments.find((x) => x.id === id)?.what
        : type === "deliverable" ? data.deliverables.find((x) => x.id === id)?.name : id;
  const add = async (m: { type: string; id: string }) => {
    setQ("");
    const [from, to] = kind === "blocked_by" ? [{ type: m.type, id: m.id }, { type: "task", id: t.id }] : [{ type: "task", id: t.id }, { type: m.type, id: m.id }];
    if (kind !== "relates" && wouldCycle(from.id, to.id, data.links)) {
      toast({ text: "That would make a circle of blockers.", tone: "error" });
      return;
    }
    await apply([{ op: "create", entity: "link", fields: { from_type: from.type, from_id: from.id, to_type: to.type, to_id: to.id, kind: kind === "relates" ? "relates" : "blocks" } }], { label: "Linked" });
  };
  const isOpen = openItemTest(data);
  return (
    <section>
      <h3 className="mb-1 text-xs font-semibold uppercase muted">Links and dependencies</h3>
      <ul className="space-y-1 text-sm">
        {links.map((l) => {
          const outgoing = data.links.find((x) => x.id === l.linkId)?.from_id === t.id;
          const label = l.kind === "blocks" ? (outgoing ? "blocks" : "blocked by") : l.kind;
          const live = l.kind === "blocks" && !outgoing && isOpen(l.otherId);
          return (
            <li key={l.linkId} className="flex items-center gap-2">
              <Badge className={live ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200" : undefined}>{label}</Badge>
              <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => l.otherType === "task" && openTask(l.otherId)}>{name(l.otherType, l.otherId) ?? "(deleted)"}</button>
              {l.kind === "blocks" && !isOpen(l.otherId) ? <span className="text-xs muted">done</span> : null}
              <button type="button" aria-label="Remove link" className="text-xs muted" onClick={() => apply([{ op: "delete", entity: "link", id: l.linkId }], { label: "Link removed" })}>✕</button>
            </li>
          );
        })}
      </ul>
      <div className="mt-1 flex gap-2">
        <Select aria-label="Link kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="blocked_by">Blocked by</option>
          <option value="blocks">Blocks</option>
          <option value="relates">Relates to</option>
        </Select>
        <div className="relative flex-1">
          <Input placeholder="Find a task or deliverable" value={q} onChange={(e) => setQ(e.target.value)} />
          {matches.length ? (
            <ul className="absolute z-10 mt-1 w-full rounded-lg border line bg-[var(--panel)] py-1 shadow">
              {matches.map((m) => (
                <li key={m.id}>
                  <button type="button" className="block w-full truncate px-3 py-1 text-left text-sm hover:bg-black/5" onClick={() => add(m)}>{m.label}</button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** FR-SRC-3: this space's own fields. */
export function CustomFields({ t, save }: { t: Task; save: (f: Record<string, unknown>, label?: string) => unknown }) {
  const { data } = useStore();
  const fields = data.customFields.filter((f) => f.space_id === t.space_id).sort((a, b) => a.position - b.position);
  if (!fields.length) return null;
  const set = (id: string, v: string | number | null) => save({ custom: { ...(t.custom ?? {}), [id]: v } });
  return (
    <div className="grid grid-cols-2 gap-3">
      {fields.map((f) => {
        const v = t.custom?.[f.id] ?? "";
        return (
          <Field key={f.id} label={f.name}>
            {f.kind === "select" ? (
              <Select className="w-full" value={String(v)} onChange={(e) => set(f.id, parseFieldInput(f, e.target.value))}>
                <option value="">—</option>
                {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>
            ) : (
              <Input type={f.kind === "number" ? "number" : f.kind === "date" ? "date" : "text"} defaultValue={String(v)} key={`${f.id}:${v}`}
                onBlur={(e) => { const next = parseFieldInput(f, e.target.value); if (next !== (t.custom?.[f.id] ?? null)) set(f.id, next); }} />
            )}
          </Field>
        );
      })}
    </div>
  );
}

/** FR-PLN-2: a time block on the day's agenda. */
export function TimeBlock({ t, save, tz }: { t: Task; save: (f: Record<string, unknown>, label?: string) => unknown; tz: string }) {
  const b = t.block_start ? toZoned(t.block_start, tz) : null;
  return (
    <fieldset className="rounded-lg border line p-3">
      <legend className="px-1 text-xs font-medium muted">Time block</legend>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Start"><Input type="datetime-local" value={b ? `${b.date}T${b.time}` : ""} onChange={(e) => {
          const v = e.target.value;
          save(v ? { block_start: fromZoned(v.slice(0, 10), v.slice(11, 16), tz), block_min: t.block_min ?? t.estimate_min ?? 30 } : { block_start: null, block_min: null }, v ? "Time blocked" : "Block removed");
        }} /></Field>
        <Field label="Minutes"><Input type="number" min={5} max={720} step={5} className="w-24" defaultValue={t.block_min ?? ""} key={`bm${t.block_min}`}
          onBlur={(e) => { const n = Number(e.target.value); if (n >= 5 && n <= 720 && n !== t.block_min) save({ block_min: n }); }} /></Field>
        {t.block_start ? <Button size="sm" tone="ghost" onClick={() => save({ block_start: null, block_min: null }, "Block removed")}>Clear</Button> : null}
      </div>
    </fieldset>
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
              <span className="w-28 shrink-0 muted">{fmtStamp(r.at)}</span>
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
