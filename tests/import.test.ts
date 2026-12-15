import { describe, expect, it } from "vitest";
import { importFields, parseCsv, rowsFromText } from "../src/lib/import";

describe("import (FR-CAP-6)", () => {
  it("parses quoted CSV with commas, quotes and newlines", () => {
    const rows = parseCsv('title,notes\n"Send deck, v2","He said ""ok""\nthen left"\nPlain,\n');
    expect(rows).toEqual([["title", "notes"], ["Send deck, v2", 'He said "ok"\nthen left'], ["Plain", ""]]);
  });
  it("maps CSV columns by header name", () => {
    const r = rowsFromText("a.csv", "Title,Due,Priority,Project,Tags\nCall bank,2026-12-20,high,Money,a;b\n");
    expect(r[0]).toMatchObject({ title: "Call bank", due: "2026-12-20", priority: "high", space: "Money", tags: "a;b" });
    const { fields, problems } = importFields(r[0], [{ id: "s1", name: "Money" }], "Asia/Kolkata");
    expect(problems).toEqual([]);
    expect(fields).toMatchObject({ title: "Call bank", priority: "P1", space_id: "s1", tags: ["a", "b"], due_has_time: false });
  });
  it("reads JSON arrays and reports problems", () => {
    const r = rowsFromText("x.json", JSON.stringify([{ title: "A", due: "next week", priority: "P9", space: "Nope" }]));
    const { fields, problems } = importFields(r[0], []);
    expect(fields.title).toBe("A");
    expect(problems).toHaveLength(3);
  });
});
