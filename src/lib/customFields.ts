import { formatDate } from "./dates";
import type { CustomField, Task } from "./types";

/** Custom fields (FR-SRC-3): show, filter and group by a space's own fields. */

export function fieldValue(t: Pick<Task, "custom">, f: Pick<CustomField, "id">): string | number | null {
  const v = t.custom?.[f.id];
  return v === undefined || v === "" ? null : v;
}

export function fieldLabel(t: Pick<Task, "custom">, f: Pick<CustomField, "id" | "kind">): string {
  const v = fieldValue(t, f);
  if (v == null) return "";
  if (f.kind === "date") return formatDate(String(v));
  return String(v);
}

/** Coerce typed input to the stored value; empty input clears the field. */
export function parseFieldInput(f: Pick<CustomField, "kind" | "options">, raw: string): string | number | null {
  const s = raw.trim();
  if (!s) return null;
  if (f.kind === "number") {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  if (f.kind === "date") return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  if (f.kind === "select") return f.options.includes(s) ? s : null;
  return s.slice(0, 500);
}

/**
 * A filter on one field. "" matches any task; "(empty)" matches tasks with no
 * value. Numbers and dates accept ">=x" and "<=x"; text matches a substring.
 */
export function matchesField(t: Pick<Task, "custom">, f: Pick<CustomField, "id" | "kind">, filter: string): boolean {
  const q = filter.trim();
  if (!q) return true;
  const v = fieldValue(t, f);
  if (q === "(empty)") return v == null;
  if (v == null) return false;
  const cmp = /^(>=|<=)\s*(.+)$/.exec(q);
  if (cmp && (f.kind === "number" || f.kind === "date")) {
    const a = f.kind === "number" ? Number(v) : String(v);
    const b = f.kind === "number" ? Number(cmp[2]) : cmp[2];
    return cmp[1] === ">=" ? a >= b : a <= b;
  }
  if (f.kind === "text") return String(v).toLowerCase().includes(q.toLowerCase());
  return String(v) === q;
}

export function groupKey(t: Pick<Task, "custom">, f: Pick<CustomField, "id" | "kind">): string {
  return fieldLabel(t, f) || "(empty)";
}
