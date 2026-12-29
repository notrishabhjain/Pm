"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/data/store";
import { METHODOLOGY_HELP, METHODOLOGY_LABEL } from "@/lib/methodology";
import { compareRank, rankBetween } from "@/lib/rank";
import type { Domain, Methodology } from "@/lib/types";
import { useUi } from "./shell/ui-state";
import { Button, Check, Field, Icon, Input, Modal, Select, Textarea } from "./ui";

/** Make a project or a personal area (FR-SPC-1, FR-MTH-1). */
export function NewProject({ onClose, kind = "project", domain: startDomain = "work" }: { onClose: () => void; kind?: "project" | "personal"; domain?: Domain }) {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const router = useRouter();
  const [name, setName] = useState("");
  const [domain, setDomain] = useState<Domain>(startDomain);
  const [methodology, setMethodology] = useState<Methodology>("scrum");
  const [goal, setGoal] = useState("");
  const [target, setTarget] = useState("");
  const [tm, setTm] = useState(true);
  const [draft, setDraft] = useState(false);
  const create = async () => {
    if (!name.trim()) return;
    const id = crypto.randomUUID();
    const last = data.spaces.filter((s) => s.kind === kind).sort(compareRank).at(-1);
    const res = await apply([{ op: "create", entity: "space", id, fields: {
      name: name.trim(), kind, domain, methodology: kind === "personal" ? "kanban" : methodology, goal: goal || null, target_date: target || null,
      tm_sync: tm, status: "active", rank: rankBetween(last?.rank, null),
    } }], { label: `Made ${name.trim()}` });
    if (!res) return;
    onClose();
    router.push(`/s/${id}`);
    if (draft && goal.trim()) setTimeout(() => openAi({ action: "space_draft_structure", focus: { entity: "space", id }, input: goal }), 600);
  };
  return (
    <Modal open onClose={onClose} title={kind === "project" ? "New project" : "New area"} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={create} disabled={!name.trim()}>Create</Button></>}>
      <div className="space-y-3">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} autoFocus /></Field>
        <div role="radiogroup" aria-label="Belongs to" className="flex gap-2">
          {(["work", "personal"] as Domain[]).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={domain === d} onClick={() => setDomain(d)}
              className={"min-h-11 flex-1 rounded-md border px-3 py-2 text-base " + (domain === d ? "border-brand bg-brand-soft font-semibold text-brand" : "line")}>
              <Icon name={d === "work" ? "briefcase" : "house"} /> {d === "work" ? "Work" : "Personal"}
            </button>
          ))}
        </div>
        {kind === "project" ? (
          <Field label="Way of working" hint={METHODOLOGY_HELP[methodology]}>
            <Select className="w-full" value={methodology} onChange={(e) => setMethodology(e.target.value as Methodology)}>
              {(Object.keys(METHODOLOGY_LABEL) as Methodology[]).map((m) => <option key={m} value={m}>{METHODOLOGY_LABEL[m]}</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="Goal or description"><Textarea rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="One or two sentences. AI can draft epics and deliverables from this." /></Field>
        {kind === "project" ? <Field label="Target date"><Input type="date" value={target} onChange={(e) => setTarget(e.target.value)} /></Field> : null}
        <Check label="Sync this space's tasks with TaskMind" checked={tm} onChange={setTm} />
        {kind === "project" ? <Check label={<><Icon name="sparkles" /> Then draft epics and deliverables with AI</>} checked={draft} onChange={setDraft} /> : null}
      </div>
    </Modal>
  );
}
