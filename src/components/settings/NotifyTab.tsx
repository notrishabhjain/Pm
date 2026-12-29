"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { pushConfigured, pushSupported, subscribePush, unsubscribePush } from "@/lib/push";
import { Button, Card, Check, Field, Input, Select } from "@/components/ui";
import { useProfileSave } from "./useProfileSave";

export function NotifyTab() {
  const { data } = useStore();
  const save = useProfileSave();
  const [msg, setMsg] = useState<string | null>(null);
  const p = data.profile;
  if (!p) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="How to reach you">
        <div className="space-y-2">
          <Check label="In the app (the bell)" checked={p.notify.in_app} onChange={(v) => save({ notify: { ...p.notify, in_app: v } })} />
          <Check label="Push to this and other devices" checked={p.notify.push} onChange={(v) => save({ notify: { ...p.notify, push: v } })} />
          <Check label="Email" checked={p.notify.email} onChange={(v) => save({ notify: { ...p.notify, email: v } })} />
          <Field label="Remind me before a timed due date (minutes)"><Input type="number" min={0} defaultValue={p.notify.before_due_min} onBlur={(e) => save({ notify: { ...p.notify, before_due_min: Number(e.target.value) } })} /></Field>
        </div>
      </Card>
      <Card title="This device">
        <p className="mb-2 text-base muted">{!pushSupported() ? "This browser cannot get push notifications. On iPhone, add the app to the Home Screen and open it from there." : !pushConfigured() ? "Push is not set up on this deployment yet (see SETUP.md)." : "Allow notifications to get reminders even when the app is closed."}</p>
        <div className="flex gap-2">
          <Button tone="primary" disabled={!pushSupported() || !pushConfigured()} onClick={async () => setMsg(await subscribePush())}>Turn on for this device</Button>
          <Button onClick={async () => setMsg(await unsubscribePush())}>Turn off</Button>
        </div>
        {msg ? <p role="status" className="mt-2 text-base">{msg}</p> : null}
      </Card>
      <Card title="Briefs" actions={<span className="text-sm muted">In the bell, and by push or email if on</span>}>
        <div className="space-y-3">
          {([["morning", "Morning brief", "Focus, what is due and what to chase"], ["evening", "Evening close-out", "What is still open, and tomorrow"]] as const).map(([k, label, help]) => (
            <div key={k} className="flex items-center gap-3">
              <div className="min-w-0 flex-1"><Check label={label} checked={p.briefs[k].on} onChange={(v) => save({ briefs: { ...p.briefs, [k]: { ...p.briefs[k], on: v } } })} /><span className="ml-6 block text-sm muted">{help}</span></div>
              <Input type="time" aria-label={`${label} time`} className="w-36" value={p.briefs[k].at ?? (k === "morning" ? "08:30" : "18:30")} disabled={!p.briefs[k].on}
                onChange={(e) => save({ briefs: { ...p.briefs, [k]: { ...p.briefs[k], at: e.target.value } } })} />
            </div>
          ))}
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1"><Check label="Weekly review reminder" checked={p.briefs.weekly.on} onChange={(v) => save({ briefs: { ...p.briefs, weekly: { ...p.briefs.weekly, on: v } } })} /><span className="ml-6 block text-sm muted">Promises slipping, projects not updated</span></div>
            <Select aria-label="Weekly day" value={p.briefs.weekly.day ?? 5} disabled={!p.briefs.weekly.on} onChange={(e) => save({ briefs: { ...p.briefs, weekly: { ...p.briefs.weekly, day: Number(e.target.value) } } })}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => <option key={d} value={i}>{d}</option>)}
            </Select>
            <Input type="time" aria-label="Weekly time" className="w-36" value={p.briefs.weekly.at ?? "16:00"} disabled={!p.briefs.weekly.on}
              onChange={(e) => save({ briefs: { ...p.briefs, weekly: { ...p.briefs.weekly, at: e.target.value } } })} />
          </div>
          <p className="text-sm muted">A brief with nothing to say is not sent.</p>
        </div>
      </Card>
      <Card title="Quiet hours">
        <div className="grid grid-cols-2 gap-3">
          <Check label="No push or email during quiet hours" checked={p.quiet_hours.enabled} onChange={(v) => save({ quiet_hours: { ...p.quiet_hours, enabled: v } })} />
          <span />
          <Field label="From"><Input type="time" value={p.quiet_hours.start} onChange={(e) => save({ quiet_hours: { ...p.quiet_hours, start: e.target.value } })} /></Field>
          <Field label="To"><Input type="time" value={p.quiet_hours.end} onChange={(e) => save({ quiet_hours: { ...p.quiet_hours, end: e.target.value } })} /></Field>
        </div>
      </Card>
    </div>
  );
}
