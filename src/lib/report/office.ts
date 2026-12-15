import type { Report, Section } from "./build";

/**
 * FR-RPT-9: Word and Excel exports, built in the browser. The libraries are
 * loaded only when asked for, so they do not weigh down the app.
 */

export async function toDocx(r: Report): Promise<Blob> {
  const d = await import("docx");
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, HeadingLevel, WidthType, BorderStyle } = d;
  const thin = { style: BorderStyle.SINGLE, size: 4, color: "D0D5DD" };
  const borders = { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin };
  const cell = (text: string, bold = false) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold, size: 18 })] })] });
  const table = (columns: string[], rows: (string | number)[][]) => new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders,
    rows: [
      new TableRow({ tableHeader: true, children: columns.map((c) => cell(c, true)) }),
      ...rows.map((row) => new TableRow({ children: row.map((c) => cell(String(c))) })),
    ],
  });
  const body = (s: Section) => {
    if (s.kind === "stats" && s.stats?.length) return [table(s.stats.map((x) => x.label), [s.stats.map((x) => x.value)])];
    if (s.kind === "table" && s.rows?.length) return [table(s.columns ?? [], s.rows)];
    if (s.kind === "text" && s.text) return s.text.split("\n").map((line) => new Paragraph({ children: [new TextRun(line)] }));
    return [new Paragraph({ children: [new TextRun({ text: s.empty ?? "Nothing in this period.", italics: true, color: "667085" })] })];
  };
  const doc = new Document({
    creator: "PM Workspace",
    title: r.title,
    styles: { default: { document: { run: { font: "Calibri", size: 21 } } } },
    sections: [{
      children: [
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(r.title)] }),
        new Paragraph({ children: [new TextRun({ text: r.subtitle, color: "667085" })] }),
        ...r.sections.flatMap((s) => [
          new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 80 }, children: [new TextRun(s.title)] }),
          ...body(s),
        ]),
      ],
    }],
  });
  return Packer.toBlob(doc);
}

/** One sheet per section, with a header row, filters and frozen panes. */
export async function toXlsx(r: Report): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "PM Workspace";
  wb.created = new Date(r.generatedAt);
  const used = new Set<string>();
  const sheetName = (t: string) => {
    const base = t.replace(/[\\/?*[\]:]/g, " ").slice(0, 28).trim() || "Sheet";
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} ${i}`;
    used.add(name.toLowerCase());
    return name;
  };
  const about = wb.addWorksheet("About");
  about.addRows([["Report", r.title], ["Period", r.subtitle], ["Made", new Date(r.generatedAt).toLocaleString()]]);
  about.getColumn(1).font = { bold: true };
  about.getColumn(1).width = 12;
  about.getColumn(2).width = 60;

  for (const s of r.sections) {
    const ws = wb.addWorksheet(sheetName(s.title));
    let columns: string[] = [];
    let rows: (string | number)[][] = [];
    if (s.kind === "stats" && s.stats) { columns = ["Measure", "Value"]; rows = s.stats.map((x) => [x.label, x.value]); }
    else if (s.kind === "table" && s.rows) { columns = s.columns ?? []; rows = s.rows; }
    else if (s.kind === "text") { columns = [s.title]; rows = (s.text ?? s.empty ?? "").split("\n").map((l) => [l]); }
    if (!columns.length) continue;
    ws.addRow(columns);
    rows.forEach((row) => ws.addRow(row.map((c) => (typeof c === "string" && /^-?\d+(\.\d+)?$/.test(c) && c.length < 15 ? Number(c) : c))));
    const head = ws.getRow(1);
    head.font = { bold: true };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2FF" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } };
    columns.forEach((c, i) => {
      const longest = Math.max(c.length, ...rows.slice(0, 200).map((row) => String(row[i] ?? "").length));
      ws.getColumn(i + 1).width = Math.min(60, Math.max(10, longest + 2));
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
