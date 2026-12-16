"use client";

import { tidyTitle } from "@/lib/tidyTitle";
import { useMemo, useState } from "react";
import { useStore } from "@/lib/data/store";
import { matchPerson, matchSpace, parseQuickAdd, quickAddFields } from "@/lib/quickadd";
import { statusFor, tzOf, spaceName } from "@/lib/data/select";
import { dueToIso, formatDue } from "@/lib/dates";
import { rankBetween, compareRank } from "@/lib/rank";
import { queueEnrich } from "@/lib/data/enrich";
import { useUi } from "./ui-state";
import { Badge, Button, Check, Input, Modal } from "../ui";

/** Quick add (FR-CAP-1): one line with markers, parsed as you type. */
export function QuickAdd() {
  const { quickAdd, closeQuickAdd } = useUi();
  const { data, apply } = useStore();
  const [text, setText] = useState("");
  const [another, setAnother] = useState(false);
  const tz = tzOf(data);
  const preset = quickAdd.preset ?? {};
  const ownNames = [data.profile?.display_name ?? ""].filter(Boolean);

  const parsed = useMemo(() => parseQuickAdd(text, { tz, weekStart: data.profile?.week_start ?? 1 }), [text, tz, data.profile?.week_start]);
  const spaceId = matchSpace(parsed.spaceToken, data.spaces) ?? (preset.space_id as string | undefined) ?? null;
  const personId = matchPerson(parsed.personToken, data.people);

  if (!quickAdd.open) return null;

  const submit = async () => {
    if (!parsed.title.trim()) return;
    if (parsed.commitment) {
      const f: Record<string, unknown> = { direction: parsed.commitment, what: parsed.title, space_id: spaceId, person_id: personId, priority: parsed.priority ?? "P2" };
      if (parsed.date) f.due_at = dueToIso(parsed.date.date, parsed.date.time, tz).due_at;
      if (parsed.personToken && !personId) {
        const pid = crypto.randomUUID();
        await apply([{ op: "create", entity: "person", id: pid, fields: { name: parsed.personToken } }, { op: "create", entity: "commitment", fields: { ...f, person_id: pid } }], { label: "Commitment added" });
      } else await apply([{ op: "create", entity: "commitment", fields: f }], { label: "Commitment added" });
    } else {
      const fields = { ...quickAddFields(parsed, spaceId, personId, tz), ...Object.fromEntries(Object.entries(preset).filter(([k]) => k !== "space_id")) };
      // a chatty or very long line becomes a tidy heading; what was typed is kept as the description
      const tidy = tidyTitle(String(fields.title ?? ""), 80, ownNames);
      if (tidy.changed && String(fields.title ?? "").length > 0) {
        if (!fields.notes) fields.notes = String(fields.title).trim();
        fields.title = tidy.title;
      }
      if (spaceId && !fields.status_id) fields.status_id = statusFor(data, spaceId, (preset.category as never) ?? "todo");
      const last = data.tasks.filter((t) => t.space_id === spaceId && !t.deleted_at).sort(compareRank).at(-1);
      fields.rank = rankBetween(last?.rank, null);
      delete fields.category;
      const res = await apply([{ op: "create", entity: "task", fields }], { label: `Added: ${parsed.title}` });
      // A moment later the AI fills in what the line did not say: description, type, priority.
      queueEnrich((res?.results ?? []).filter((r) => r.entity === "task").map((r) => r.id));
    }
    setText("");
    if (!another) closeQuickAdd();
  };

  return (
    <Modal open onClose={closeQuickAdd} title="Quick add" footer={
      <>
        <Check label="Add another" checked={another} onChange={setAnother} />
        <span className="flex-1" />
        <Button onClick={closeQuickAdd}>Cancel</Button>
        <Button tone="primary" onClick={submit} disabled={!parsed.title.trim()}>Add</Button>
      </>
    }>
      <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }}
        aria-label="What needs doing" placeholder="Send deck to @asha #payments !p1 fri 5pm ~30m" />
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {parsed.commitment ? <Badge className="bg-amber-100 text-amber-800">{parsed.commitment === "owe" ? "I owe" : "Owed to me"}</Badge> : null}
        <Badge>{spaceName(data, spaceId)}</Badge>
        {parsed.date ? <Badge>{formatDue(dueToIso(parsed.date.date, parsed.date.time, tz).due_at, !!parsed.date.time, tz)}</Badge> : null}
        {parsed.priority ? <Badge>{parsed.priority}</Badge> : null}
        {parsed.personToken ? <Badge>{personId ? data.people.find((p) => p.id === personId)?.name : `${parsed.personToken} (new person)`}</Badge> : null}
        {parsed.estimateMin ? <Badge>{parsed.estimateMin} min</Badge> : null}
        {parsed.points != null ? <Badge>{parsed.points} pts</Badge> : null}
        {parsed.spaceToken && !matchSpace(parsed.spaceToken, data.spaces) ? <Badge className="text-red-600">No space “{parsed.spaceToken}”</Badge> : null}
      </div>
      <p className="mt-3 text-xs muted">
        Markers: <code>#space</code> <code>@person</code> <code>!p0–!p3</code> <code>~30m</code> <code>*3</code> (points), dates like “kal 5 baje”, “next fri”, “15 Jan”.
        Start with “I owe” or “waiting on:” for a commitment.
      </p>
    </Modal>
  );
}
