"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { fmtDay } from "@/lib/dates";
import { followUpText, looksHinglish, promiseOf, whatsappLink, whatsappNumber, type Lang, type Tone } from "@/lib/followUp";
import type { Commitment, Op, Person, Task } from "@/lib/types";
import { useUi } from "./shell/ui-state";
import { Button, Modal, Select, Textarea } from "./ui";

/** FR-CMT-6: one ready message about a late task or a promise. You read it, and you send it. */
export function FollowUp() {
  const { followUp, openFollowUp } = useUi();
  const { data } = useStore();
  if (!followUp) return null;
  const t = "task" in followUp ? data.tasks.find((x) => x.id === followUp.task) ?? null : null;
  const c = "commitment" in followUp ? data.commitments.find((x) => x.id === followUp.commitment) ?? null : t ? promiseOf(t.id, data.commitments, data.links) : null;
  if (!t && !c) return null;
  return <Dialog key={JSON.stringify(followUp)} t={t} c={c} onClose={() => openFollowUp(null)} />;
}

function Dialog({ t, c, onClose }: { t: Task | null; c: Commitment | null; onClose: () => void }) {
  const { data, apply, toast } = useStore();
  const tz = tzOf(data);
  const direction = t ? (t.category === "waiting" ? "owed" : "owe") : c!.direction;
  const person: Person | null = data.people.find((p) => p.id === (t ? (direction === "owed" ? t.waiting_person_id : t.from_person_id) ?? c?.person_id : c!.person_id)) ?? null;
  const [tone, setTone] = useState<Tone>(c && c.slip_count >= 1 ? "firm" : "friendly");
  const [lang, setLang] = useState<Lang>(looksHinglish(t?.evidence ?? c?.source_quote) ? "hi" : "en");
  const what = t?.title ?? c!.what;
  const write = (tn: Tone, l: Lang) => followUpText({ what, due_at: t ? t.due_at : c!.due_at, direction, person: person?.name ?? null }, tn, l, tz);
  const [text, setText] = useState(() => write(tone, lang));
  const first = person?.name.split(" ")[0];

  // opening or copying it is the follow-up: it is noted, so you are not asked again for a few days
  const note = () => {
    if (direction !== "owed" || !c) return;
    void apply([{ op: "update", entity: "commitment", id: c.id, fields: { nudged_at: new Date().toISOString() } } as Op], { quiet: true });
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch { toast({ text: "Could not copy. Select the text and copy it yourself.", tone: "error" }); return; }
    note();
    toast({ text: "Copied. Paste it where you talk to them.", tone: "ok" });
    onClose();
  };
  const linkClass = "inline-flex items-center rounded-lg border line px-3 py-1.5 text-sm hover:bg-black/5";
  return (
    <Modal open onClose={onClose} title={direction === "owed" ? `Follow up${first ? ` with ${first}` : ""}` : `Let ${first ?? "them"} know`} footer={<>
      <Button onClick={copy}>Copy</Button>
      {person?.email ? <a className={linkClass} href={`mailto:${person.email}?subject=${encodeURIComponent(what)}&body=${encodeURIComponent(text)}`} onClick={() => { note(); onClose(); }}>Email</a> : null}
      <a className="inline-flex items-center rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700" href={whatsappLink(person?.phone, text)}
        target="_blank" rel="noreferrer" onClick={() => { note(); onClose(); }}>Open WhatsApp</a>
    </>}>
      <div className="space-y-3">
        <p className="text-sm font-medium">{what}</p>
        <div className="flex flex-wrap items-center gap-2">
          {direction === "owed" ? (
            <Select aria-label="Tone" value={tone} onChange={(e) => { const v = e.target.value as Tone; setTone(v); setText(write(v, lang)); }}>
              <option value="friendly">Friendly</option><option value="firm">Firm</option>
            </Select>
          ) : null}
          <Select aria-label="Language" value={lang} onChange={(e) => { const v = e.target.value as Lang; setLang(v); setText(write(tone, v)); }}>
            <option value="en">English</option><option value="hi">Hinglish</option>
          </Select>
          {c?.nudged_at ? <span className="text-xs muted">Last followed up {fmtDay(c.nudged_at)}</span> : null}
        </div>
        <Textarea rows={5} aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} />
        <p className="text-xs muted">
          Nothing is sent until you press send yourself.
          {!whatsappNumber(person?.phone) ? ` ${first ? `There is no number for ${first} yet, so` : "The person is not known, so"} WhatsApp will ask who to send it to.` : ""}
        </p>
      </div>
    </Modal>
  );
}
