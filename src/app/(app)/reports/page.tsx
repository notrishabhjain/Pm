"use client";

import { useMemo, useState } from "react";
import { useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { buildReport, SECTION_LABEL, TEMPLATES, type Scope, type ScopeKind, type SectionId } from "@/lib/report/build";
import { PERIOD_LABEL, resolvePeriod, type PeriodPreset } from "@/lib/report/periods";
import { toCsvFiles, toMarkdown } from "@/lib/report/render";
import { toPdf } from "@/lib/report/pdf";
import { useUi } from "@/components/shell/ui-state";
import { toDocx, toXlsx } from "@/lib/report/office";
import { Compare, MyMetrics } from "@/components/ReportExtras";
import { Button, Card, Check, download, Field, Input, Menu, PageHeader, Select, Tabs, Textarea } from "@/components/ui";

const SCOPES: Record<ScopeKind, string> = {
  my_tasks: "My tasks (everything)", project: "One project", projects: "Several projects", all_projects: "All projects", space: "One space (any kind)", person: "One person", sprint: "One sprint",
};
const ALL_SECTIONS = Object.keys(SECTION_LABEL) as SectionId[];

/** Reports (FR-RPT-1..11): the builder, period comparison and personal metrics. */
export default function ReportsPage() {
  const [tab, setTab] = useState<"build" | "compare" | "metrics">("build");
  return (
    <div>
      <PageHeader title="Reports" sub="Pick what, when and which sections. Nothing leaves your browser unless you ask AI for a narrative." />
      <Tabs label="Reports" value={tab} onChange={setTab} tabs={[{ id: "build", label: "Build a report" }, { id: "compare", label: "Compare periods" }, { id: "metrics", label: "My metrics" }]} />
      {tab === "build" ? <Builder /> : tab === "compare" ? <Compare /> : <MyMetrics />}
    </div>
  );
}

/** The report builder: any scope, any period, export to PDF, Word, Excel, Markdown or CSV. Built in the browser. */
function Builder() {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const tz = tzOf(data);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ScopeKind>("my_tasks");
  const [ids, setIds] = useState<string[]>([]);
  const [preset, setPreset] = useState<PeriodPreset>("this_week");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sections, setSections] = useState<SectionId[]>(TEMPLATES.my_tasks.sections);
  const [narrative, setNarrative] = useState("");
  const [audience, setAudience] = useState("my manager");

  const period = resolvePeriod(preset, { tz, weekStart: data.profile?.week_start ?? 1, from: from || undefined, to: to || undefined });
  const scope: Scope = { kind, ids };
  const report = useMemo(() => buildReport({
    spaces: data.spaces, statuses: data.statuses, tasks: data.tasks, commitments: data.commitments, deliverables: data.deliverables,
    sprints: data.sprints, risks: data.raid, decisions: data.decisions, updates: data.updates, people: data.people,
  }, { title: title || undefined, scope, period, sections, tz, narrative }), [data, title, kind, ids, period.from, period.to, sections, tz, narrative]);

  const needsIds = kind !== "my_tasks" && kind !== "all_projects";
  const options = kind === "person" ? data.people.map((p) => ({ id: p.id, name: p.name }))
    : kind === "sprint" ? data.sprints.map((s) => ({ id: s.id, name: `${data.spaces.find((x) => x.id === s.space_id)?.name}: ${s.name}` }))
      : data.spaces.filter((s) => kind === "space" || s.kind === "project").map((s) => ({ id: s.id, name: s.name }));
  const fileBase = `${report.title.replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-").toLowerCase()}-${period.from}-${period.to}`;

  const applyTemplate = (key: string) => {
    if (key === "project_status" || key === "my_tasks") {
      const t = TEMPLATES[key];
      setKind(t.scope); setSections(t.sections); setIds([]); setTitle("");
      return;
    }
    const t = data.reportTemplates.find((x) => x.id === key);
    if (!t) return;
    const sc = t.scope as Scope;
    setKind(sc.kind); setIds(sc.ids ?? []); setSections(t.sections as SectionId[]); setTitle(t.name);
    if (t.relative_period) setPreset(t.relative_period as PeriodPreset);
  };

  return (
    <div>
      <div className="no-print mb-3 flex justify-end gap-2">
        <Menu label="Templates ▾" buttonClass="border line px-3 py-1.5" items={[
          { label: TEMPLATES.project_status.name, onClick: () => applyTemplate("project_status") },
          { label: TEMPLATES.my_tasks.name, onClick: () => applyTemplate("my_tasks") },
          ...(data.reportTemplates.length ? ["sep" as const] : []),
          ...data.reportTemplates.map((t) => ({ label: t.name, onClick: () => applyTemplate(t.id) })),
        ]} />
        <Button onClick={async () => {
          const name = prompt("Save these settings as a template named:", title || report.title);
          if (name) await apply([{ op: "create", entity: "report_template", fields: { name, scope, sections, relative_period: preset === "custom" ? null : preset, options: {} } }], { label: "Template saved" });
        }}>Save as template</Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="no-print space-y-4">
          <Card title="What">
            <div className="space-y-3">
              <Field label="Title (optional)"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={report.title} /></Field>
              <Field label="Scope">
                <Select className="w-full" value={kind} onChange={(e) => { setKind(e.target.value as ScopeKind); setIds([]); }}>
                  {Object.entries(SCOPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              {needsIds ? (
                kind === "projects" ? (
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {options.map((o) => <Check key={o.id} label={o.name} checked={ids.includes(o.id)} onChange={(v) => setIds((x) => (v ? [...x, o.id] : x.filter((y) => y !== o.id)))} />)}
                  </div>
                ) : (
                  <Select className="w-full" value={ids[0] ?? ""} onChange={(e) => setIds(e.target.value ? [e.target.value] : [])} aria-label="Which">
                    <option value="">Choose…</option>
                    {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                )
              ) : null}
            </div>
          </Card>
          <Card title="When">
            <Select className="w-full" value={preset} onChange={(e) => setPreset(e.target.value as PeriodPreset)}>
              {Object.entries(PERIOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            {preset === "custom" ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
                <Input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            ) : null}
            <p className="mt-2 text-xs muted">{period.from} to {period.to}</p>
          </Card>
          <Card title="Sections">
            <div className="space-y-1">
              {ALL_SECTIONS.map((s) => <Check key={s} label={SECTION_LABEL[s]} checked={sections.includes(s)} onChange={(v) => setSections((x) => (v ? ALL_SECTIONS.filter((y) => x.includes(y) || y === s) : x.filter((y) => y !== s)))} />)}
            </div>
          </Card>
          {sections.includes("narrative") ? (
            <Card title="Narrative">
              <Field label="Audience and tone"><Input value={audience} onChange={(e) => setAudience(e.target.value)} /></Field>
              <Textarea rows={6} className="mt-2" value={narrative} onChange={(e) => setNarrative(e.target.value)} placeholder="Write it, or ask AI" />
              <Button className="mt-2" onClick={() => openAi({
                action: "report_narrative", input: `Audience and tone: ${audience}`,
                source: toMarkdown({ ...report, sections: report.sections.filter((s) => s.id !== "narrative") }),
                onText: setNarrative,
              })}>✨ Write with AI</Button>
            </Card>
          ) : null}
        </div>

        <div>
          <div className="no-print mb-3 flex flex-wrap gap-2">
            <Button tone="primary" onClick={async () => download(`${fileBase}.pdf`, await toPdf(report))}>PDF</Button>
            <Button onClick={async () => download(`${fileBase}.docx`, await toDocx(report))}>Word</Button>
            <Button onClick={async () => download(`${fileBase}.xlsx`, await toXlsx(report))}>Excel</Button>
            <Button onClick={() => download(`${fileBase}.md`, toMarkdown(report), "text/markdown")}>Markdown</Button>
            <Button onClick={() => toCsvFiles(report).forEach((f, i) => setTimeout(() => download(`${fileBase}-${f.name}`, f.content, "text/csv"), i * 250))}>CSV</Button>
            <Button onClick={() => navigator.clipboard.writeText(toMarkdown(report))}>Copy</Button>
            <Button onClick={() => window.print()}>Print</Button>
            <Button tone="ghost" onClick={() => openAi({ action: "report_qa", title: "Ask about this period" })}>✨ Ask a question</Button>
          </div>
          <article className="panel p-6">
            <h2 className="text-xl font-semibold">{report.title}</h2>
            <p className="mb-4 text-sm muted">{report.subtitle}</p>
            {needsIds && !ids.length ? <p className="text-sm text-amber-700">Choose which {kind === "person" ? "person" : kind === "sprint" ? "sprint" : "project"} to report on.</p> : null}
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
          </article>
        </div>
      </div>
    </div>
  );
}
