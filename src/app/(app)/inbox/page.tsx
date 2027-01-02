"use client";

import { queueEnrich } from "@/lib/data/enrich";
import { tidyTitle } from "@/lib/tidyTitle";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { fmtStamp } from "@/lib/dates";
import { useStore } from "@/lib/data/store";
import { isOpenTask, statusFor, tzOf } from "@/lib/data/select";
import { useTaskActions } from "@/lib/data/actions";
import { importFields, rowsFromText, type ImportRow } from "@/lib/import";
import type { InboxItem, Op } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { AiSuggestions, ToConfirm } from "@/components/InboxExtras";
import { Button, Empty, Icon, Menu, Modal, PageHeader, Select, Textarea } from "@/components/ui";

/**
 * Confirm (FR-CAP-2..7, FR-SYN-9): everything that needs a yes or no, kept off
 * your tasks until you answer, as on the phone. Things you captured here and
 * have not sorted are below. Filing loose tasks is at ?tab=home, from More.
 */
export default function ConfirmPage() {
  return <Suspense><Confirm /></Suspense>;
}

function Confirm() {
  // read from the address, so tapping Confirm in the bar always comes back to Confirm
  const filing = useSearchParams().get("tab") === "home";
  const router = useRouter();
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const { moveToSpace } = useTaskActions();
  const [dump, setDump] = useState("");
  const [importing, setImporting] = useState<{ name: string; rows: ImportRow[] } | null>(null);

  const items = data.inbox.filter((i) => !i.triaged_at).sort((a, b) => (a.captured_at < b.captured_at ? 1 : -1));
  const unfiled = data.tasks.filter((t) => !t.space_id && isOpenTask(t) && !t.tm_inbox);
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
    // the heading is the ask; the whole captured text stays as the description
    const heading = tidyTitle(i.text, 80, [data.profile?.display_name ?? ""].filter(Boolean));
    return apply([
      { op: "create", entity: "task", id, fields: { ...(heading.changed ? { notes: i.text.slice(0, 2000) } : {}), title: heading.title.slice(0, 500), space_id: spaceId, status_id: spaceId ? statusFor(data, spaceId, "todo") : null, source_type: "pm", source_label: "inbox" } },
      triage(i, `task:${id}`),
    ], { label: "Made a task" }).then((r) => { queueEnrich([id]); return r; });
  };
  const toCommitment = (i: InboxItem, direction: "owe" | "owed") => {
    const id = crypto.randomUUID();
    return apply([{ op: "create", entity: "commitment", id, fields: { what: i.text.slice(0, 500), direction, source_type: "manual" } }, triage(i, `commitment:${id}`)], { label: "Made a commitment" });
  };

  if (filing) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="File loose tasks" sub="Tasks with no project or area. Filing is optional."
          actions={<>
            <Button onClick={() => router.replace("/inbox")}>Back to Confirm</Button>
            {unfiled.length ? <Button onClick={() => openAi({ action: "inbox_triage" })}><Icon name="sparkles" /> Suggest with AI</Button> : null}
          </>} />
        <AiSuggestions />
        <div className="panel mt-4 p-3">
          {unfiled.length ? unfiled.map((t) => (
            <DraggableTaskRow key={t.id} t={t} showSpace={false} extra={
              <Select aria-label="Move to" value="" onChange={(e) => e.target.value && moveToSpace(t, e.target.value)} className="py-1 text-sm">
                <option value="">Move to…</option>
                {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            } />
          )) : <Empty>Every task has a home.</Empty>}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="To confirm" />
      <div className="space-y-6">
        <ToConfirm />
        <AiSuggestions />
        {items.length ? (
          <section aria-label="Captured notes">
            <h2 className="mb-2 text-lg font-semibold">Your notes<span className="ml-2 text-base font-normal muted">{items.length}</span></h2>
            <ul className="space-y-3">
              {items.map((i) => (
                <li key={i.id} className="panel p-4">
                  <p className="whitespace-pre-wrap break-words text-base">{i.text}</p>
                  <p className="mt-1 text-sm muted">
                    {i.source.replace("_", " ")} · {fmtStamp(i.captured_at)}
                    {i.source_url ? <> · <a className="underline tap" href={i.source_url} target="_blank" rel="noopener noreferrer">Open the source</a></> : null}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button tone="primary" size="sm" onClick={() => toTask(i, null)}>Yes, add</Button>
                    <Button size="sm" onClick={() => apply([triage(i, "dismissed")], { label: "Moved to Skipped and dropped" })}>No</Button>
                    <Menu label="More" tone="ghost" items={[
                      ...spaces.map((s) => ({ label: `Task in ${s.name}`, onClick: () => toTask(i, s.id) })),
                      "sep",
                      { label: "I owe this", onClick: () => toCommitment(i, "owe") },
                      { label: "Someone owes me this", onClick: () => toCommitment(i, "owed") },
                      { label: <><Icon name="sparkles" /> Split with AI</>, onClick: () => openAi({ action: "inbox_split", source: i.text }) },
                    ]} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <details className="panel p-4">
          <summary className="min-h-11 cursor-pointer content-center text-base font-semibold">Write several things down, or import a file</summary>
          <Textarea rows={3} value={dump} onChange={(e) => setDump(e.target.value)} aria-label="Brain dump"
            placeholder={"One thing per line, any language.\nCall CA about advance tax\nAsha ne bola deck Friday tak bhej degi"} />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button tone="primary" onClick={saveDump} disabled={!dump.trim()}>Save</Button>
            <Button onClick={() => openAi({ action: "inbox_split", source: dump, title: "Split into tasks, promises and decisions" })} disabled={!dump.trim()}><Icon name="sparkles" /> Split with AI</Button>
            <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full bg-surface-2 px-5 text-base font-semibold hover:bg-edge">
              Import CSV / JSON
              <input type="file" accept=".csv,.json,text/csv,application/json" className="sr-only" onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try { setImporting({ name: f.name, rows: rowsFromText(f.name, await f.text()) }); } catch (err) { alert(`Could not read ${f.name}: ${(err as Error).message}`); }
                e.target.value = "";
              }} />
            </label>
          </div>
        </details>
      </div>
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
        <table className="sheet-table text-base">
          <thead><tr className="text-left text-sm muted"><th className="py-1">Title</th><th>Due</th><th>Priority</th><th>Space</th><th>Notes</th></tr></thead>
          <tbody>
            {parsed.slice(0, 200).map(({ fields, problems }, i) => (
              <tr key={i} className="border-t line align-top">
                <td className="py-1 pr-2">{String(fields.title)}</td>
                <td className="pr-2">{rows[i].due ?? ""}</td>
                <td className="pr-2">{String(fields.priority ?? "P2")}</td>
                <td className="pr-2">{data.spaces.find((s) => s.id === fields.space_id)?.name ?? "Unfiled"}</td>
                <td className="text-sm text-warn">{problems.join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > 200 ? <p className="mt-2 text-sm muted">Showing the first 200 of {rows.length}.</p> : null}
    </Modal>
  );
}
