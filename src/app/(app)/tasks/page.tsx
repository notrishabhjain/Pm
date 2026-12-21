"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/lib/data/store";
import { OPEN_FILTER, TaskList } from "@/components/TaskList";
import { Button, Input, Menu, Modal, PageHeader, Field, Check } from "@/components/ui";
import type { TaskFilters } from "@/lib/types";

/** All tasks, with filters that can be saved as views (FR-TSK-8, FR-SRC-3). */
export default function TasksPage() {
  return <Suspense><Tasks /></Suspense>;
}

function Tasks() {
  const { data, apply } = useStore();
  const params = useSearchParams();
  const router = useRouter();
  const viewId = params.get("view");
  const listParam = params.get("list") as TaskFilters["list"] | null;
  const view = data.savedViews.find((v) => v.id === viewId);
  const [filters, setFilters] = useState<TaskFilters>(() => (listParam ? { ...OPEN_FILTER, list: listParam } : OPEN_FILTER));
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [pin, setPin] = useState(true);
  useEffect(() => { if (view) setFilters(view.filters); }, [view]);
  const views = data.savedViews.filter((v) => v.entity === "task").sort((a, b) => a.position - b.position);

  return (
    <div>
      <PageHeader title={view ? view.name : "Tasks"} sub={view ? "Saved view" : "Every task, from here and from your phone. ⇄ marks the ones synced with TaskMind."} actions={<>
        {views.length ? <Menu label="Views ▾" buttonClass="border line px-3 py-1.5" items={[
          { label: "All open tasks", onClick: () => { router.push("/tasks"); setFilters(OPEN_FILTER); } },
          ...views.map((v) => ({ label: `${v.pinned ? "📌 " : ""}${v.name}`, onClick: () => router.push(`/tasks?view=${v.id}`) })),
        ]} /> : null}
        {view ? <>
          <Button onClick={() => apply([{ op: "update", entity: "saved_view", id: view.id, fields: { filters } }], { label: "View updated" })}>Update view</Button>
          <Button onClick={() => apply([{ op: "update", entity: "saved_view", id: view.id, fields: { pinned: !view.pinned } }], { label: view.pinned ? "Unpinned" : "Pinned" })}>{view.pinned ? "Unpin" : "Pin"}</Button>
          <Button tone="ghost" onClick={async () => { await apply([{ op: "delete", entity: "saved_view", id: view.id }], { label: "View deleted" }); router.push("/tasks"); }}>Delete view</Button>
        </> : <Button onClick={() => setSaving(true)}>Save as view</Button>}
      </>} />
      <TaskList tasks={data.tasks} filters={filters} onFilters={setFilters} />
      {saving ? (
        <Modal open onClose={() => setSaving(false)} title="Save view" footer={<><Button onClick={() => setSaving(false)}>Cancel</Button><Button tone="primary" disabled={!name.trim()} onClick={async () => {
          const id = crypto.randomUUID();
          await apply([{ op: "create", entity: "saved_view", id, fields: { name: name.trim(), entity: "task", filters, pinned: pin, position: views.length } }], { label: "View saved" });
          setSaving(false);
          router.push(`/tasks?view=${id}`);
        }}>Save</Button></>}>
          <div className="space-y-3">
            <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. P1s due this week" /></Field>
            <Check label="Pin to the sidebar" checked={pin} onChange={setPin} />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
