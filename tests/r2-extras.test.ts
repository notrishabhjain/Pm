import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { Refs } from "@/lib/ai/context";
import { toDocx, toXlsx } from "@/lib/report/office";
import type { Report } from "@/lib/report/build";

const report: Report = {
  title: "Weekly status", subtitle: "1 Dec – 7 Dec", generatedAt: "2026-12-07T10:00:00Z",
  period: { from: "2026-12-01", to: "2026-12-07", label: "Last week" },
  sections: [
    { id: "summary", title: "Summary", kind: "stats", stats: [{ label: "Done", value: 4 }, { label: "Overdue", value: 1 }] },
    { id: "completed", title: "Completed", kind: "table", columns: ["Task", "Points"], rows: [["Write PRD", "3"], ["Review: deck", 2]] },
    { id: "risks", title: "Risks / issues", kind: "table", columns: ["Risk"], rows: [] },
    { id: "narrative", title: "Narrative", kind: "text", text: "Good week.\nOne slip." },
  ],
};

describe("Refs.from (FR-AI-9)", () => {
  it("rebuilds stored refs and keeps numbering after them", () => {
    const r = Refs.from({ t1: { entity: "task", id: "a" }, s3: { entity: "space", id: "b" } });
    expect(r.resolve("t1")).toEqual({ entity: "task", id: "a" });
    expect(r.ref("task", "a")).toBe("t1");
    expect(r.ref("space", "c")).toBe("s4");
    expect(r.known().sort()).toEqual(["s3", "s4", "t1"]);
  });
  it("ignores broken entries", () => {
    const r = Refs.from({ t1: { entity: "task", id: "" } } as never);
    expect(r.known()).toEqual([]);
  });
});

describe("office exports (FR-RPT-9)", () => {
  it("makes an Excel workbook with a sheet per section and filters", async () => {
    const blob = await toXlsx(report);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const book = await zip.file("xl/workbook.xml")!.async("string");
    for (const name of ["About", "Summary", "Completed", "Risks   issues", "Narrative"]) expect(book).toContain(`name="${name}"`);
    const sheets = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f));
    const xml = await Promise.all(sheets.map((f) => zip.file(f)!.async("string")));
    expect(xml.some((x) => x.includes("<autoFilter ref=\"A1:B3\""))).toBe(true);
  });
  it("makes a Word document with the title and tables", async () => {
    const blob = await toDocx(report);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const doc = await zip.file("word/document.xml")!.async("string");
    expect(doc).toContain("Weekly status");
    expect(doc).toContain("Write PRD");
    expect(doc).toContain("<w:tbl>");
  });
});
