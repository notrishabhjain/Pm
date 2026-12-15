"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import type { Entity } from "@/lib/types";
import { Button, Empty, PageHeader, Spinner } from "@/components/ui";

interface Row { entity: Entity; id: string; label: string; deleted_at: string }

const SOURCES: { entity: Entity; table: string; col: string }[] = [
  { entity: "task", table: "pm_task", col: "title" }, { entity: "space", table: "pm_space", col: "name" },
  { entity: "commitment", table: "pm_commitment", col: "what" }, { entity: "deliverable", table: "pm_deliverable", col: "name" },
  { entity: "note", table: "pm_note", col: "title" }, { entity: "decision", table: "pm_decision", col: "title" },
  { entity: "raid", table: "pm_raid_item", col: "title" }, { entity: "person", table: "pm_person", col: "name" },
  { entity: "sprint", table: "pm_sprint", col: "name" },
];

/** Trash (FR-TSK-11): deleted items stay 30 days and can be restored. */
export default function TrashPage() {
  const { apply } = useStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = async () => {
    const all = await Promise.all(SOURCES.map(async (s) => {
      const { data } = await supabase.from(s.table).select(`id, ${s.col}, deleted_at`).not("deleted_at", "is", null).order("deleted_at", { ascending: false }).limit(200);
      return ((data ?? []) as unknown as Record<string, string>[]).map((r) => ({ entity: s.entity, id: r.id, label: r[s.col], deleted_at: r.deleted_at }));
    }));
    setRows(all.flat().filter((r) => r.deleted_at).sort((a, b) => b.deleted_at.localeCompare(a.deleted_at)));
  };
  useEffect(() => { void load(); }, []);
  const restore = async (r: Row) => {
    const res = await apply([{ op: "restore", entity: r.entity, id: r.id }], { label: `Restored: ${r.label}` });
    if (res) setRows((x) => x?.filter((y) => y.id !== r.id) ?? null);
  };
  return (
    <div>
      <PageHeader title="Trash" sub="Items are removed for good 30 days after deletion." />
      {!rows ? <Spinner /> : rows.length ? (
        <ul className="panel divide-y line">
          {rows.map((r) => {
            const left = Math.max(0, 30 - Math.floor((Date.now() - new Date(r.deleted_at).getTime()) / 86400000));
            return (
              <li key={r.entity + r.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-24 text-xs uppercase muted">{r.entity}</span>
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                <span className="text-xs muted">{left} days left</span>
                <Button size="sm" onClick={() => restore(r)}>Restore</Button>
              </li>
            );
          })}
        </ul>
      ) : <Empty>Trash is empty.</Empty>}
    </div>
  );
}
