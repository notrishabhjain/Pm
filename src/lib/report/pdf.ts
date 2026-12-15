import type { Report } from "./build";

/** PDF export with jsPDF + autotable, built in the browser (FR-RPT-4). */
export async function toPdf(r: Report): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 40;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  let y = margin;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(r.title, margin, y);
  y += 20;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(`${r.subtitle}. Generated ${new Date(r.generatedAt).toLocaleString("en-IN")}.`, margin, y);
  doc.setTextColor(0);
  y += 24;

  const ensure = (h: number) => {
    if (y + h > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      y = margin;
    }
  };

  for (const s of r.sections) {
    ensure(40);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(s.title, margin, y);
    y += 8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    if (s.kind === "stats" || s.kind === "table") {
      const head = s.kind === "stats" ? [["Measure", "Value"]] : [s.columns ?? []];
      const body = s.kind === "stats" ? (s.stats ?? []).map((x) => [String(x.label), String(x.value)]) : (s.rows ?? []).map((row) => row.map(String));
      if (!body.length) {
        y += 14;
        doc.setTextColor(110);
        doc.text(s.empty ?? "Nothing to show.", margin, y);
        doc.setTextColor(0);
        y += 18;
        continue;
      }
      autoTable(doc, {
        startY: y + 4, head, body, margin: { left: margin, right: margin },
        styles: { fontSize: 9, cellPadding: 4, overflow: "linebreak" },
        headStyles: { fillColor: [79, 70, 229] },
        theme: "striped",
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
    } else {
      const text = (s.text?.trim() ? s.text : s.empty ?? "").replace(/\*\*/g, "");
      const lines = doc.splitTextToSize(text, width) as string[];
      y += 14;
      for (const line of lines) {
        ensure(14);
        doc.text(line, margin, y);
        y += 13;
      }
      y += 10;
    }
  }
  return doc.output("blob");
}
