"use client";

import { fmtDay, fmtStamp } from "@/lib/dates";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { buildReport, type Report, type Scope, type SectionId } from "@/lib/report/build";
import { PERIOD_LABEL, resolvePeriod, type PeriodPreset } from "@/lib/report/periods";
import { toMarkdown } from "@/lib/report/render";
import { toPdf } from "@/lib/report/pdf";
import { toDocx, toXlsx } from "@/lib/report/office";
import type { ReportDraft, ReportSchedule, ReportTemplate } from "@/lib/types";
import { Badge, Button, Card, Check, download, Empty, Field, Input, Select } from "@/components/ui";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The sections of a built report, as shown on screen. */
export function ReportSections({ report }: { report: Report }) {
  return (
    <>
      {report.sections.map((s) => (
        <section key={s.id} className="mb-5">
          <h3 className="mb-2 border-b line pb-1 text-sm font-semibold">{s.title}</h3>
          {s.kind === "stats" && s.stats ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{s.stats.map((x) => <div key={x.label} className="rounded-lg bg-black/[0.03] px-3 py-2 dark:bg-white/5"><div className="text-xs muted">{x.label}</div><div className="text-lg font-semibold">{x.value}</div></div>)}</div>
          ) : s.kind === "table" && s.rows?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs muted">{s.columns?.map((c) => <th key={c} className="py-1 pr-3">{c}</th>)}</tr></thead>
                <tbody>{s.rows.map((r, i) => <tr key={i} className="border-t line">{r.map((c, j) => <td key={j} className="py-1 pr-3 align-top">{c}</td>)}</tr>)}</tbody>
              </table>
            </div>
          ) : s.kind === "text" && s.text ? <p className="whitespace-pre-wrap text-sm">{s.text}</p> : <p className="text-sm muted">{s.empty ?? "Nothing in this period."}</p>}
        </section>
      ))}
    </>
  );
}

export function describeSchedule(s: ReportSchedule | null | undefined): string {
  if (!s?.on) return "Not scheduled";
  const when = s.freq === "daily" ? "Every weekday" : s.freq === "monthly" ? `Monthly on day ${s.dom ?? 1}` : `Every ${DAYS[s.day ?? 5]}`;
  return `${when} at ${s.at || "15:00"} · ${PERIOD_LABEL[s.period as PeriodPreset] ?? s.period}`;
}

/** FR-RPT-12: report drafts prepared on a schedule, and the schedules themselves. */
export function ReportDrafts({ openId }: { openId: string | null }) {
  const { data } = useStore();
  const router = useRouter();
  const drafts = useMemo(() => [...data.reportDrafts].sort((a, b) => b.created_at.localeCompare(a.created_at)), [data.reportDrafts]);
  const [sel, setSel] = useState<string | null>(openId ?? drafts[0]?.id ?? null);
  useEffect(() => { if (openId) setSel(openId); }, [openId]);
  const draft = drafts.find((d) => d.id === sel) ?? null;
  return (
    <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
      <div className="space-y-4">
        <Card title="Drafts">
          {drafts.length ? (
            <ul className="space-y-1">
              {drafts.map((d) => (
                <li key={d.id}>
                  <button className={`w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10 ${d.id === sel ? "bg-black/5 dark:bg-white/10" : ""}`}
                    onClick={() => { setSel(d.id); router.replace(`/reports?draft=${d.id}`); }}>
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{d.name}</span>
                      {!d.reviewed_at ? <Badge className="ml-auto bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">New</Badge> : null}
                    </div>
                    <div className="text-xs muted">{d.as_of_day} · {PERIOD_LABEL[d.preset as PeriodPreset] ?? d.preset}</div>
                  </button>
                </li>
              ))}
            </ul>
          ) : <Empty>No drafts yet. Schedule a saved template below, and a draft appears here (with a notification) when it is due.</Empty>}
        </Card>
        <Schedules />
      </div>
      <div>{draft ? <DraftView key={draft.id} draft={draft} /> : null}</div>
    </div>
  );
}

function DraftView({ draft }: { draft: ReportDraft }) {
  const { data, reload, toast } = useStore();
  const tz = tzOf(data);
  const tpl = data.reportTemplates.find((t) => t.id === draft.template_id);
  // The period is resolved as it stood on the day the draft was made, not today.
  const period = useMemo(() => resolvePeriod((PERIOD_LABEL[draft.preset as PeriodPreset] ? draft.preset : "this_week") as PeriodPreset,
    { tz: "UTC", now: new Date(`${draft.as_of_day}T12:00:00Z`), weekStart: data.profile?.week_start ?? 1 }), [draft.preset, draft.as_of_day, data.profile?.week_start]);
  const report = useMemo(() => tpl ? buildReport({
    spaces: data.spaces, statuses: data.statuses, tasks: data.tasks, commitments: data.commitments, deliverables: data.deliverables,
    sprints: data.sprints, risks: data.raid, decisions: data.decisions, updates: data.updates, people: data.people,
  }, { title: tpl.name, scope: tpl.scope as Scope, period, sections: (tpl.sections as SectionId[]).filter((s) => s !== "narrative"), tz, narrative: "" }) : null,
  [tpl, data, period, tz]);

  const save = async (fields: Partial<Pick<ReportDraft, "content_md" | "built_at" | "reviewed_at">>) => {
    const { error } = await supabase.from("pm_report_draft").update(fields).eq("id", draft.id);
    if (error) toast({ text: errorText(error), tone: "error" });
    await reload();
  };
  // The first time a draft is opened, keep a snapshot of what it said then.
  useEffect(() => {
    if (report && !draft.content_md) void save({ content_md: toMarkdown(report), built_at: new Date().toISOString() });
  }, [draft.id, !!report]);

  if (!report) {
    return (
      <Card title={draft.name}>
        <p className="text-sm muted">The template behind this draft was deleted. What it said when it was first opened:</p>
        {draft.content_md ? <pre className="mt-2 whitespace-pre-wrap text-sm">{draft.content_md}</pre> : <Empty>Nothing was saved.</Empty>}
      </Card>
    );
  }
  const fileBase = `${report.title.replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-").toLowerCase()}-${period.from}-${period.to}`;
  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        {draft.reviewed_at
          ? <Badge>Reviewed {fmtDay(draft.reviewed_at)}</Badge>
          : <Button tone="primary" onClick={() => save({ reviewed_at: new Date().toISOString() })}>Mark reviewed</Button>}
        <Button onClick={async () => download(`${fileBase}.pdf`, await toPdf(report))}>PDF</Button>
        <Button onClick={async () => download(`${fileBase}.docx`, await toDocx(report))}>Word</Button>
        <Button onClick={async () => download(`${fileBase}.xlsx`, await toXlsx(report))}>Excel</Button>
        <Button onClick={() => download(`${fileBase}.md`, toMarkdown(report), "text/markdown")}>Markdown</Button>
        <Button onClick={() => navigator.clipboard.writeText(toMarkdown(report))}>Copy</Button>
        <Button tone="ghost" onClick={() => save({ content_md: toMarkdown(report), built_at: new Date().toISOString() })} title="Keep what it says now as the snapshot">Rebuild</Button>
      </div>
      <p className="no-print mb-2 text-xs muted">
        Prepared {draft.as_of_day} for {period.from} to {period.to}. It shows your data as it is now; nothing has been sent.
        {draft.built_at ? ` Snapshot kept ${fmtStamp(draft.built_at)}.` : ""}
        {tpl?.sections.includes("narrative") ? " Add a narrative in Build a report with this template." : ""}
      </p>
      <article className="panel p-6">
        <h2 className="text-xl font-semibold">{report.title}</h2>
        <p className="mb-4 text-sm muted">{report.subtitle}</p>
        <ReportSections report={report} />
      </article>
    </div>
  );
}

function Schedules() {
  const { data } = useStore();
  if (!data.reportTemplates.length) {
    return <Card title="Schedules"><Empty>Save a report as a template in Build a report, then schedule it here.</Empty></Card>;
  }
  return (
    <Card title="Schedules">
      <p className="mb-2 text-xs muted">A draft is prepared in your time zone when it is due. You review it and send it yourself.</p>
      <ul className="space-y-3">{data.reportTemplates.map((t) => <ScheduleRow key={t.id} tpl={t} />)}</ul>
    </Card>
  );
}

function ScheduleRow({ tpl }: { tpl: ReportTemplate }) {
  const { apply } = useStore();
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<ReportSchedule>(tpl.schedule ?? { on: true, freq: "weekly", day: 5, at: "15:00", period: tpl.relative_period ?? "this_week" });
  const save = async (next: ReportSchedule | null) => {
    await apply([{ op: "update", entity: "report_template", id: tpl.id, fields: { schedule: next } }], { label: next?.on ? "Schedule report" : "Stop report schedule" });
    setOpen(false);
  };
  return (
    <li className="text-sm">
      <div className="flex items-center gap-2">
        <span className="truncate font-medium">{tpl.name}</span>
        <Button size="sm" className="ml-auto" onClick={() => setOpen(!open)}>{open ? "Close" : "Edit"}</Button>
      </div>
      <div className="text-xs muted">{describeSchedule(tpl.schedule)}</div>
      {open ? (
        <div className="mt-2 space-y-2 rounded-lg border line p-2">
          <Field label="How often">
            <Select className="w-full" value={s.freq} onChange={(e) => setS({ ...s, freq: e.target.value as ReportSchedule["freq"] })}>
              <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="daily">Every weekday</option>
            </Select>
          </Field>
          {s.freq === "weekly" ? (
            <Field label="On">
              <Select className="w-full" value={s.day ?? 5} onChange={(e) => setS({ ...s, day: Number(e.target.value) })}>
                {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </Select>
            </Field>
          ) : s.freq === "monthly" ? (
            <Field label="Day of the month">
              <Input type="number" min={1} max={28} value={s.dom ?? 1} onChange={(e) => setS({ ...s, dom: Math.min(28, Math.max(1, Number(e.target.value) || 1)) })} />
            </Field>
          ) : null}
          <Field label="At"><Input type="time" value={s.at} onChange={(e) => setS({ ...s, at: e.target.value })} /></Field>
          <Field label="Covering">
            <Select className="w-full" value={s.period} onChange={(e) => setS({ ...s, period: e.target.value })}>
              {Object.entries(PERIOD_LABEL).filter(([k]) => k !== "custom").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Check label="On" checked={s.on} onChange={(on) => setS({ ...s, on })} />
          <div className="flex gap-2">
            <Button tone="primary" size="sm" onClick={() => save(s)}>Save</Button>
            {tpl.schedule ? <Button size="sm" tone="ghost" onClick={() => save(null)}>Remove schedule</Button> : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}
