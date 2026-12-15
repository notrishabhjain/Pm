import type { Cell, Report, Section } from "./build";

/** Markdown and CSV renderers (FR-RPT-4). PDF lives in pdf.ts (browser only). */

const mdCell = (c: Cell) => String(c ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");

export function sectionToMarkdown(s: Section): string {
  const out = [`## ${s.title}`, ""];
  if (s.kind === "stats" && s.stats) {
    out.push("| Measure | Value |", "| --- | --- |", ...s.stats.map((x) => `| ${mdCell(x.label)} | ${mdCell(x.value)} |`));
  } else if (s.kind === "table" && s.columns) {
    if (!s.rows?.length) out.push(`_${s.empty ?? "Nothing to show."}_`);
    else {
      out.push(`| ${s.columns.map(mdCell).join(" | ")} |`, `| ${s.columns.map(() => "---").join(" | ")} |`);
      for (const r of s.rows) out.push(`| ${r.map(mdCell).join(" | ")} |`);
    }
  } else {
    out.push(s.text?.trim() ? s.text.trim() : `_${s.empty ?? "Nothing to show."}_`);
  }
  return out.join("\n");
}

export function toMarkdown(r: Report): string {
  return [`# ${r.title}`, "", `${r.subtitle}. Generated ${new Date(r.generatedAt).toLocaleString("en-IN")}.`, "", ...r.sections.map((s) => sectionToMarkdown(s) + "\n")].join("\n");
}

export function csvEscape(c: Cell): string {
  const s = String(c ?? "");
  // guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(columns: string[], rows: Cell[][]): string {
  return [columns, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}

/** One CSV file per section. */
export function toCsvFiles(r: Report): { name: string; content: string }[] {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return r.sections.map((s, i) => {
    let content: string;
    if (s.kind === "stats") content = toCsv(["Measure", "Value"], (s.stats ?? []).map((x) => [x.label, x.value]));
    else if (s.kind === "table") content = toCsv(s.columns ?? [], s.rows ?? []);
    else content = toCsv(["Text"], [[s.text ?? ""]]);
    return { name: `${String(i + 1).padStart(2, "0")}-${slug(s.title)}.csv`, content };
  });
}
