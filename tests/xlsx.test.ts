import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { columnName, writeXlsx } from "@/lib/report/xlsx";
import { toSheets } from "@/lib/report/office";
import type { Report } from "@/lib/report/build";

const report = {
  title: "Status", subtitle: "This week", generatedAt: "2026-12-24T06:00:00Z",
  sections: [
    { id: "a", kind: "table", title: "Tasks: open/late", columns: ["Task", "Days"], rows: [["=HYPERLINK(\"x\")", "12"], ["R&D <b> \u0001", 3]] },
    { id: "b", kind: "table", title: "Tasks: open/late", columns: ["Task"], rows: [["x"]] },
    { id: "c", kind: "text", title: "Notes", text: "one\ntwo" },
  ],
} as unknown as Report;

describe("Excel export", () => {
  it("names columns", () => expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]));
  it("makes one uniquely named sheet per section and turns numbers into numbers", () => {
    const s = toSheets(report);
    expect(s.map((x) => x.name)).toEqual(["About", "Tasks  open late", "Tasks  open late 2", "Notes"]);
    expect(s[1].rows).toEqual([["Task", "Days"], ["=HYPERLINK(\"x\")", 12], ["R&D <b> \u0001", 3]]);
    expect(s[3].rows).toEqual([["Notes"], ["one"], ["two"]]);
  });
  it("writes text as text, escaped, never as a formula", async () => {
    const zip = await JSZip.loadAsync(await writeXlsx(toSheets(report)));
    const xml = await zip.file("xl/worksheets/sheet2.xml")!.async("string");
    expect(xml).not.toContain("<f>");
    expect(xml).toContain("R&amp;D &lt;b&gt; </t>");
    expect(xml).toContain('<c r="B2"><v>12</v></c>');
    expect(xml).toContain('<autoFilter ref="A1:B3"/>');
    expect(Object.keys(zip.files).filter((f) => f.startsWith("xl/worksheets/sheet"))).toHaveLength(4);
  });
});
