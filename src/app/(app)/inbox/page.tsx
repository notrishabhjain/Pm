"use client";

import { useEffect, useRef, useState } from "react";
import { LinkPreviews } from "@/components/LinkPreviews";
import { useStore } from "@/lib/data/store";
import { isOpenTask, statusFor, tzOf } from "@/lib/data/select";
import { useTaskActions } from "@/lib/data/actions";
import { importFields, rowsFromText, type ImportRow } from "@/lib/import";
import type { InboxItem, Op } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { AiSuggestions, TaskMindMaybes } from "@/components/InboxExtras";
import { Button, Card, Empty, Menu, Modal, PageHeader, Select, Textarea } from "@/components/ui";

/** Inbox (FR-CAP-2..7): capture fast, triage later, import in bulk. */
export default function InboxPage() {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const { moveToSpace } = useTaskActions();
  const [dump, setDump] = useState("");
  const [importing, setImporting] = useState<{ name: string; rows: ImportRow[] } | null>(null);

  const items = data.inbox.filter((i) => !i.triaged_at).sort((a, b) => (a.captured_at < b.captured_at ? 1 : -1));
  const unfiled = data.tasks.filter((t) => !t.space_id && isOpenTask(t));
  const spaces = data.spaces.filter((s) => !s.archived_at);

  // FR-CAP-5: text and links shared from another app arrive as /inbox?title=&text=&url=
  const shared = useRef(false);
  useEffect(() => {
    if (shared.current) return;
    const q = new URLSearchParams(window.location.search);
    const parts = [q.get("title"), q.get("text"), q.get("url")].map((v) => v?.trim()).filter((v): v is string => !!v);
    const text = [...new Set(parts)].join("\n").slice(0, 5000);
    if (!text) return;
    shared.current = true;
    window.history.replaceState(null, "", "/inbox"); // a reload must not capture it twice
    void apply([{ op: "create", entity: "inbox", fields: { text, source: "share", source_ref: q.get("url")?.trim() || null } }], { label: "Shared item captured" });
  }, [apply]);

  const saveDump = async () => {
    const lines = dump.split("\n").map((l) => l.replace(/^\s*[-*•\d.)]+\s*/, "").trim()).filter(Boolean);
    if (!lines.length) return;
    await apply(lines.map((text) => ({ op: "create", entity: "inbox", fields: { text, source: "brain_dump" } })), { label: `${lines.length} captured` });
    setDump("");
  };

  const triage = (i: InboxItem, outcome: string) => ({ op: "update", entity: "inbox", id: i.id, fields: { triaged_at: new Date().toISOString(), outcome } } as Op);

  const toTask = (i: InboxItem, spaceId: string | null) => {
    const id = crypto.randomUUID();
    return apply([
      { op: "create", entity: "task", id, fields: { title: i.text.slice(0, 500), space_id: spaceId, status_id: spaceId ? statusFor(data, spaceId, "todo") : null, source_type: "pm", source_label: "inbox" } },
      triage(i, `task:${id}`),
    ], { label: "Made a task" });
  };
  const toCommitment = (i: InboxItem, direction: "owe" | "owed") => {
    const id = crypto.randomUUID();
    return apply([{ op: "create", entity: "commitment", id, fields: { what: i.text.slice(0, 500), direction, source_type: "manual" } }, triage(i, `commitment:${id}`)], { label: "Made a commitment" });
  };

  return (
    <div>
      <PageHeader title="Inbox" sub="Everything captured but not yet filed."
        actions={<>
          <label className="inline-flex cursor-pointer items-center rounded-lg border line bg-[var(--panel)] px-3 py-1.5 text-sm font-medium hover:bg-black/5">
            Import CSV / JSON
            <input type="file" accept=".csv,.json,text/csv,application/json" className="sr-only" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try { setImporting({ name: f.name, rows: rowsFromText(f.name, await f.text()) }); } catch (err) { alert(`Could not read ${f.name}: ${(err as Error).message}`); }
              e.target.value = "";
            }} />
          </label>
          {unfiled.length ? <Button onClick={() => openAi({ action: "inbox_triage" })}>✨ Triage with AI</Button> : null}
        </>} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Brain dump">
          <Textarea rows={6} value={dump} onChange={(e) => setDump(e.target.value)} aria-label="Brain dump"
            placeholder={"One thing per line, any language.\nCall CA about advance tax\nAsha ne bola deck Friday tak bhej degi\n…"} />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button tone="primary" onClick={saveDump} disabled={!dump.trim()}>Save to Inbox</Button>
            <Button onClick={() => openAi({ action: "inbox_split", source: dump, title: "Split into tasks, promises and decisions" })} disabled={!dump.trim()}>✨ Split with AI</Button>
          </div>
        </Card>

        <Card title={`Captured (${items.length})`}>
          {items.length ? (
            <ul className="divide-y line">
              {items.map((i) => (
                <li key={i.id} className="flex items-start gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="whitespace-pre-wrap break-words text-sm">{i.text}</p>
                    <p className="text-[11px] muted">
                      {i.source.replace("_", " ")} · {new Date(i.captured_at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
                      {i.source_url ? <> · <a className="underline" href={i.source_url} target="_blank" rel="noopener noreferrer">{i.source === "slack" ? "Open in Slack" : "Open the source"}</a></> : null}
                    </p>
                    <LinkPreviews text={i.text} className="mt-1" />
                  </div>
                  <Menu label="File ▾" items={[
                    { label: "Task in Inbox", onClick: () => toTask(i, null) },
                    ...spaces.map((s) => ({ label: `Task in ${s.name}`, onClick: () => toTask(i, s.id) })),
                    "sep",
                    { label: "I owe this", onClick: () => toCommitment(i, "owe") },
                    { label: "Someone owes me this", onClick: () => toCommitment(i, "owed") },
                    { label: "✨ Split with AI", onClick: () => openAi({ action: "inbox_split", source: i.text }) },
                    "sep",
                    { label: "Dismiss", onClick: () => apply([triage(i, "dismissed")], { label: "Dismissed" }) },
                  ]} />
                </li>
              ))}
            </ul>
          ) : <Empty>Nothing waiting. Press Q anywhere to capture.</Empty>}
        </Card>
      </div>

      <AiSuggestions />
      <TaskMindMaybes />

      <Card className="mt-4" title={`Tasks without a space (${unfiled.length})`} actions={<span className="text-xs muted">Drag onto a space in the sidebar</span>}>
        {unfiled.length ? unfiled.map((t) => (
          <DraggableTaskRow key={t.id} t={t} showSpace={false} extra={
            <Select aria-label="Move to space" value="" onChange={(e) => e.target.value && moveToSpace(t, e.target.value)} className="py-0.5 text-xs">
              <option value="">Move to…</option>
              {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          } />
        )) : <Empty>All tasks are filed.</Empty>}
      </Card>

      {importing ? <ImportDialog name={importing.name} rows={importing.rows} onClose={() => setImporting(null)} /> : null}
    </div>
  );
}

function ImportDialog({ name, rows, onClose }: { name: string; rows: ImportRow[]; onClose: () => void }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const parsed = rows.map((r) => importFields(r, data.spaces, tz));
  const go = async () => {
    const ops: Op[] = parsed.map(({ fields }) => ({
      op: "create", entity: "task",
      fields: { ...fields, status_id: fields.space_id ? statusFor(data, fields.space_id as string, "todo") : null },
    }));
    for (let i = 0; i < ops.length; i += 500) {
      await apply(ops.slice(i, i + 500), { actor: "import", source: `import:${name}`, label: `Imported ${Math.min(i + 500, ops.length)} of ${ops.length}` });
    }
    onClose();
  };
  return (
    <Modal open onClose={onClose} wide title={`Import ${name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={go} disabled={!rows.length}>Import {rows.length} task{rows.length === 1 ? "" : "s"}</Button></>}>
      {!rows.length ? <Empty>No rows with a title were found. The first row must be a header with a “title” column.</Empty> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs muted"><th className="py-1">Title</th><th>Due</th><th>Priority</th><th>Space</th><th>Notes</th></tr></thead>
          <tbody>
            {parsed.slice(0, 200).map(({ fields, problems }, i) => (
              <tr key={i} className="border-t line align-top">
                <td className="py-1 pr-2">{String(fields.title)}</td>
                <td className="pr-2">{rows[i].due ?? ""}</td>
                <td className="pr-2">{String(fields.priority ?? "P2")}</td>
                <td className="pr-2">{data.spaces.find((s) => s.id === fields.space_id)?.name ?? "Inbox"}</td>
                <td className="text-xs text-amber-700">{problems.join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > 200 ? <p className="mt-2 text-xs muted">Showing the first 200 of {rows.length}.</p> : null}
    </Modal>
  );
}
