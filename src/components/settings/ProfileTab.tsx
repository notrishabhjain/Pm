"use client";

import { COMMON_ZONES, offsetLabel, zoneLabel } from "@/lib/dates";
import { useStore } from "@/lib/data/store";
import { WEIGHT_KEYS } from "@/lib/scoring";
import { PRIORITIES, type Profile } from "@/lib/types";
import { Button, Card, Empty, Field, Input, Select } from "@/components/ui";
import { useProfileSave } from "./useProfileSave";

const ALL_ZONES: string[] = (() => {
  try { return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone"); } catch { return ["Asia/Kolkata", "UTC"]; }
})();

/** India first, then the common zones, then everything else. */
function ZonePicker({ value, onChange }: { value: string; onChange: (z: string) => void }) {
  const common = new Set(COMMON_ZONES.map(([z]) => z));
  const known = common.has(value) || ALL_ZONES.includes(value);
  return (
    <Select className="w-full" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Time zone">
      <optgroup label="Common">
        {COMMON_ZONES.map(([z, label]) => <option key={z} value={z}>{label}, {offsetLabel(z)}</option>)}
      </optgroup>
      <optgroup label="All zones">
        {!known ? <option value={value}>{value}</option> : null}
        {ALL_ZONES.filter((z) => !common.has(z)).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")} ({offsetLabel(z)})</option>)}
      </optgroup>
    </Select>
  );
}

export function ProfileTab() {
  const { data } = useStore();
  const p = data.profile;
  const save = useProfileSave();
  if (!p) return <Empty>Loading…</Empty>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="You">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Display name" className="col-span-2"><Input defaultValue={p.display_name ?? ""} onBlur={(e) => save({ display_name: e.target.value || null })} /></Field>
          <Field label="Time zone" className="col-span-2" hint={`Due times, reminders, briefs and quiet hours all follow this. Now: ${zoneLabel(p.time_zone)}.`}><ZonePicker value={p.time_zone} onChange={(z) => save({ time_zone: z })} /></Field>
          <Field label="Week starts on"><Select className="w-full" value={p.week_start} onChange={(e) => save({ week_start: Number(e.target.value) })}>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>
          <Field label="Working hours from"><Input type="time" value={p.working_hours.start} onChange={(e) => save({ working_hours: { ...p.working_hours, start: e.target.value } })} /></Field>
          <Field label="to"><Input type="time" value={p.working_hours.end} onChange={(e) => save({ working_hours: { ...p.working_hours, end: e.target.value } })} /></Field>
          <Field label="Day size (most tasks ✨ Plan my day picks)"><Select className="w-full" value={p.focus_size} onChange={(e) => save({ focus_size: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 7, 10, 12, 15, 20, 25, 30].map((n) => <option key={n}>{n}</option>)}</Select></Field>
          <Field label="Close out the day at"><Input type="time" value={p.closeout_time} onChange={(e) => save({ closeout_time: e.target.value })} /></Field>
        </div>
      </Card>
      <Card title="Look and words">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Theme"><Select className="w-full" value={p.theme} onChange={(e) => save({ theme: e.target.value as Profile["theme"] })}><option value="system">Follow the device</option><option value="light">Light</option><option value="dark">Dark</option></Select></Field>
          <Field label="Clock"><Select className="w-full" value={p.clock24 ? "24" : "12"} onChange={(e) => save({ clock24: e.target.value === "24" })}><option value="12">12-hour</option><option value="24">24-hour</option></Select></Field>
          {PRIORITIES.map((k) => (
            <Field key={k} label={`${k} means`}><Input defaultValue={p.priority_labels[k]} onBlur={(e) => save({ priority_labels: { ...p.priority_labels, [k]: e.target.value } })} /></Field>
          ))}
        </div>
      </Card>
      <Card title="What Today suggests" className="lg:col-span-2" actions={p.score_weights ? <Button size="sm" tone="ghost" onClick={() => save({ score_weights: null })}>Reset</Button> : null}>
        <p className="mb-3 text-sm muted">How much each reason counts when Today picks suggestions. 0 turns a reason off; 2 counts it double.</p>
        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {WEIGHT_KEYS.map(({ key, label }) => {
            const v = p.score_weights?.[key] ?? 1;
            return (
              <label key={key} className="flex items-center gap-2 text-sm">
                <span className="w-40 shrink-0">{label}</span>
                <input type="range" min={0} max={3} step={0.5} value={v} aria-label={`${label} weight`} className="min-w-0 flex-1 accent-brand-600"
                  onChange={(e) => save({ score_weights: { ...(p.score_weights ?? {}), [key]: Number(e.target.value) } })} />
                <span className="w-8 text-right tabular-nums text-xs muted">×{v}</span>
              </label>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
