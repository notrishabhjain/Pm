"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { Button, Card, download } from "@/components/ui";

const EXPORT_TABLES = [
  "pm_profile", "pm_space", "pm_workflow_status", "pm_task", "pm_commitment", "pm_commitment_change", "pm_deliverable", "pm_person", "pm_project_person",
  "pm_sprint", "pm_sprint_snapshot", "pm_phase", "pm_link", "pm_raid_item", "pm_decision", "pm_note", "pm_status_update", "pm_inbox_item", "pm_review",
  "pm_saved_view", "pm_report_template", "pm_tm_mapping", "pm_tm_link",
  "pm_custom_field", "pm_routine", "pm_deliverable_review", "pm_deliverable_version", "pm_weekly_plan",
  "pm_calendar_source", "pm_calendar_event", "pm_attachment", "pm_ai_suggestion",
];

export function DataTab() {
  const [busy, setBusy] = useState<string | null>(null);
  const exportAll = async (withFiles: boolean) => {
    setBusy("Reading tables…");
    try {
      const out: Record<string, unknown[]> = {};
      for (const t of EXPORT_TABLES) {
        const rows: unknown[] = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await supabase.from(t).select("*").range(from, from + 999);
          if (error || !data) break;
          rows.push(...data);
          if (data.length < 1000) break;
        }
        out[t] = rows;
      }
      const day = new Date().toISOString().slice(0, 10);
      const json = JSON.stringify({ exported_at: new Date().toISOString(), version: 2, tables: out }, null, 2);
      if (!withFiles) { download(`pm-workspace-export-${day}.json`, json, "application/json"); return; }
      // FR-DAT-5: a zip with data.json and every attachment still stored
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      zip.file("data.json", json);
      const files = (out.pm_attachment ?? []) as { id: string; name: string; path: string; deleted_at: string | null }[];
      let n = 0, missing = 0;
      for (const f of files) {
        setBusy(`Adding files ${++n} of ${files.length}…`);
        const { data: blob, error } = await supabase.storage.from("pm-attachments").download(f.path);
        if (error || !blob) { missing++; continue; }
        zip.file(`attachments/${f.id}-${f.name.replace(/[\\/:*?"<>|]+/g, "_")}`, blob);
      }
      if (missing) zip.file("attachments/MISSING.txt", `${missing} file(s) could not be read and are not included.`);
      setBusy("Packing…");
      download(`pm-workspace-export-${day}.zip`, await zip.generateAsync({ type: "blob" }), "application/zip");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title="Export everything">
      <p className="mb-3 text-base muted">Every table of yours, including deleted items still in Trash, and the files attached to items. Your AI key is not included.</p>
      <div className="flex flex-wrap gap-2">
        <Button tone="primary" onClick={() => exportAll(true)} disabled={!!busy}>Download zip (data and files)</Button>
        <Button onClick={() => exportAll(false)} disabled={!!busy}>Data only (JSON)</Button>
      </div>
      {busy ? <p role="status" className="mt-2 text-base muted">{busy}</p> : null}
    </Card>
  );
}
