"use client";

import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { useSession } from "./AuthGate";
import { Button, Icon, IconButton } from "./ui";

const ATTACH_BUCKET = "pm-attachments";
const MAX_ATTACH = 25 * 1024 * 1024;

function sizeLabel(n: number): string {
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
        <h3 className="text-base font-bold tracking-tight">Attachments</h3>
        <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : "Attach file"}</Button>
        <input ref={input} type="file" multiple className="hidden" aria-label="Choose files to attach" onChange={(e) => upload(e.target.files)} />
      </div>
      {files.length ? (
        <ul className="space-y-1 text-base">
          {files.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <Icon name="paperclip" />
              <button type="button" className="min-w-0 flex-1 break-words text-left hover:underline min-h-11 underline-offset-4" onClick={() => open(a.path)}>{a.name}</button>
              <span className="text-sm muted">{sizeLabel(a.size_bytes)}</span>
              <IconButton icon="x" label={`Remove ${a.name}`} onClick={() => apply([{ op: "delete", entity: "attachment", id: a.id }], { label: `Removed ${a.name}` })} />
            </li>
          ))}
        </ul>
      ) : <p className="text-sm muted">Up to 25 MB a file. Stored privately.</p>}
    </section>
  );
}
