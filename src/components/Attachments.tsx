"use client";

import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { useSession } from "./AuthGate";
import { Button } from "./ui";

export const ATTACH_BUCKET = "pm-attachments";
export const MAX_ATTACH = 25 * 1024 * 1024;

export function sizeLabel(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Files on any item (FR-DAT-5), stored privately in Supabase Storage under
 * your own folder. Deleting moves the file to Trash; it is removed for good
 * 30 days later.
 */
export function Attachments({ entityType, entityId }: { entityType: string; entityId: string }) {
  const { data, apply, toast } = useStore();
  const session = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const files = data.attachments.filter((a) => a.entity_id === entityId).sort((a, b) => b.created_at.localeCompare(a.created_at));

  const upload = async (list: FileList | null) => {
    const owner = session?.user.id;
    if (!list?.length || !owner) return;
    setBusy(true);
    for (const f of Array.from(list)) {
      if (f.size > MAX_ATTACH) { toast({ text: `${f.name} is over 25 MB.`, tone: "error" }); continue; }
      const safe = f.name.replace(/[^\w.\- ]+/g, "_").slice(-120) || "file";
      const path = `${owner}/${entityType}/${entityId}/${crypto.randomUUID()}-${safe}`;
      const { error } = await supabase.storage.from(ATTACH_BUCKET).upload(path, f, { contentType: f.type || undefined, upsert: false });
      if (error) { toast({ text: `${f.name}: ${error.message}`, tone: "error" }); continue; }
      await apply([{ op: "create", entity: "attachment", fields: {
        entity_type: entityType, entity_id: entityId, name: f.name.slice(0, 255), size_bytes: f.size, mime: f.type || null, path,
      } }], { label: `Attached ${f.name}` });
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  };

  const open = async (path: string) => {
    const { data: signed, error } = await supabase.storage.from(ATTACH_BUCKET).createSignedUrl(path, 120);
    if (error || !signed) { toast({ text: error?.message ?? "Could not open the file", tone: "error" }); return; }
    window.open(signed.signedUrl, "_blank", "noopener");
  };

  return (
    <section>
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase muted">Attachments</h3>
        <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : "Attach file"}</Button>
        <input ref={input} type="file" multiple className="hidden" aria-label="Choose files to attach" onChange={(e) => upload(e.target.files)} />
      </div>
      {files.length ? (
        <ul className="space-y-1 text-sm">
          {files.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <span aria-hidden>📎</span>
              <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => open(a.path)}>{a.name}</button>
              <span className="text-xs muted">{sizeLabel(a.size_bytes)}</span>
              <button type="button" aria-label={`Remove ${a.name}`} className="text-xs muted" onClick={() => apply([{ op: "delete", entity: "attachment", id: a.id }], { label: `Removed ${a.name}` })}>✕</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs muted">Up to 25 MB a file. Stored privately.</p>}
    </section>
  );
}
