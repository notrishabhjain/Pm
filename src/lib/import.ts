import { dueToIso, DEFAULT_TZ } from "./dates";
import type { Priority, Space } from "./types";
import { PRIORITIES } from "./types";

/**
 * CSV and JSON import (FR-CAP-6). Columns or keys: title (required), notes,
 * due (YYYY-MM-DD, optional HH:MM after a space), priority (P0-P3), space
 * (name), tags (separated by ; or |), points, estimate (minutes).
 */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export interface ImportRow {
  title: string;
  notes?: string;
  due?: string;
  priority?: string;
  space?: string;
  tags?: string;
  points?: string | number;
  estimate?: string | number;
}

export function rowsFromText(name: string, text: string): ImportRow[] {
  if (name.toLowerCase().endsWith(".json") || /^\s*[[{]/.test(text)) {
    const j = JSON.parse(text);
    const arr = Array.isArray(j) ? j : Array.isArray(j?.tasks) ? j.tasks : [];
    return arr.map((o: Record<string, unknown>) => ({
      title: String(o.title ?? o.name ?? ""), notes: o.notes as string, due: (o.due ?? o.due_at ?? o.dueDate) as string,
      priority: o.priority as string, space: (o.space ?? o.project) as string,
      tags: Array.isArray(o.tags) ? (o.tags as string[]).join(";") : (o.tags as string), points: o.points as number, estimate: o.estimate as number,
    })).filter((r: ImportRow) => r.title.trim());
  }
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const at = (r: string[], ...names: string[]) => {
    for (const n of names) { const i = head.indexOf(n); if (i >= 0) return r[i]?.trim() || undefined; }
    return undefined;
  };
  return rows.slice(1).map((r) => ({
    title: at(r, "title", "name", "task") ?? "", notes: at(r, "notes", "description"), due: at(r, "due", "due_at", "due date"),
    priority: at(r, "priority"), space: at(r, "space", "project"), tags: at(r, "tags", "labels"), points: at(r, "points", "story points"), estimate: at(r, "estimate", "estimate_min"),
  })).filter((r) => r.title);
}

const PRI_WORDS: Record<string, Priority> = { urgent: "P0", high: "P1", medium: "P2", low: "P3" };

export function importFields(r: ImportRow, spaces: Pick<Space, "id" | "name">[], tz = DEFAULT_TZ): { fields: Record<string, unknown>; problems: string[] } {
  const problems: string[] = [];
  const f: Record<string, unknown> = { title: r.title.trim().slice(0, 500), source_type: "import" };
  if (r.notes) f.notes = r.notes;
  if (r.priority) {
    const p = r.priority.toUpperCase();
    const pri = (PRIORITIES as string[]).includes(p) ? (p as Priority) : PRI_WORDS[r.priority.toLowerCase()];
    if (pri) f.priority = pri; else problems.push(`priority “${r.priority}” not understood`);
  }
  if (r.due) {
    const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(r.due.trim());
    if (m) Object.assign(f, dueToIso(m[1], m[2] ?? null, tz)); else problems.push(`due “${r.due}” is not YYYY-MM-DD`);
  }
  if (r.space) {
    const s = spaces.find((x) => x.name.toLowerCase() === r.space!.trim().toLowerCase());
    if (s) f.space_id = s.id; else problems.push(`no space “${r.space}” (goes to Inbox)`);
  }
  if (r.tags) f.tags = String(r.tags).split(/[;|]/).map((t) => t.trim()).filter(Boolean);
  if (r.points !== undefined && r.points !== "" && !Number.isNaN(Number(r.points))) f.story_points = Number(r.points);
  if (r.estimate !== undefined && r.estimate !== "" && !Number.isNaN(Number(r.estimate))) f.estimate_min = Math.round(Number(r.estimate));
  return { fields: f, problems };
}
