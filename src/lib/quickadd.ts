import { parseDatePhrase, stripPhrase, dueToIso, type ParsedDate } from "./dates";
import type { Person, Priority, Space } from "./types";

/**
 * Quick-add markers (FR-CAP-1): date words, #space, @person, !priority,
 * ~estimate. "Send deck to @asha #payments !p1 fri 5pm ~30m".
 */
export interface QuickAddResult {
  title: string;
  date: ParsedDate | null;
  spaceToken: string | null;
  personToken: string | null;
  priority: Priority | null;
  estimateMin: number | null;
  points: number | null;
  /** "owe"/"owed" when the text starts with "I owe" / "owes me" style markers */
  commitment: "owe" | "owed" | null;
}

const PRI: Record<string, Priority> = {
  p0: "P0", "0": "P0", urgent: "P0", asap: "P0",
  p1: "P1", "1": "P1", high: "P1",
  p2: "P2", "2": "P2", medium: "P2", med: "P2",
  p3: "P3", "3": "P3", low: "P3", someday: "P3",
};

export function parseQuickAdd(raw: string, opts: { tz?: string; now?: Date; weekStart?: number } = {}): QuickAddResult {
  let text = ` ${raw.trim()} `;
  let spaceToken: string | null = null;
  let personToken: string | null = null;
  let priority: Priority | null = null;
  let estimateMin: number | null = null;
  let points: number | null = null;
  let commitment: "owe" | "owed" | null = null;

  text = text.replace(/\s#"([^"]+)"/u, (_m, name: string) => { spaceToken = name; return " "; });
  text = text.replace(/\s#([\p{L}\p{N}_-]+)/u, (_m, name: string) => { spaceToken ??= name; return " "; });
  text = text.replace(/\s@"([^"]+)"/u, (_m, name: string) => { personToken = name; return " "; });
  text = text.replace(/\s@([\p{L}\p{N}_.-]+)/u, (_m, name: string) => { personToken ??= name; return " "; });
  text = text.replace(/\s!(p[0-3]|[0-3]|urgent|asap|high|medium|med|low|someday)(?=\s)/iu, (_m, p: string) => {
    priority = PRI[p.toLowerCase()] ?? null;
    return " ";
  });
  text = text.replace(/\s~(\d+(?:\.\d+)?)\s*(m|min|mins|h|hr|hrs|d)?(?=\s)/iu, (_m, n: string, u?: string) => {
    const v = Number(n);
    const unit = (u ?? "m").toLowerCase();
    estimateMin = Math.round(unit.startsWith("h") ? v * 60 : unit === "d" ? v * 480 : v);
    return " ";
  });
  text = text.replace(/\s\*(\d+(?:\.\d+)?)(?:sp|pts?)?(?=\s)/iu, (_m, n: string) => { points = Number(n); return " "; });
  text = text.replace(/^\s*(?:i owe|owe:)\s+/iu, () => { commitment = "owe"; return " "; });
  text = text.replace(/^\s*(?:owed:|waiting on:?)\s+/iu, () => { commitment = "owed"; return " "; });

  const date = parseDatePhrase(text, opts);
  const title = stripPhrase(text, date).replace(/\s{2,}/g, " ").trim();
  return { title, date, spaceToken, personToken, priority, estimateMin, points, commitment };
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/** Best match for "#token" among spaces: exact, then prefix, then contains. */
export function matchSpace(token: string | null, spaces: Pick<Space, "id" | "name" | "archived_at" | "deleted_at">[]): string | null {
  if (!token) return null;
  const t = norm(token);
  const live = spaces.filter((s) => !s.archived_at && !s.deleted_at);
  return (
    live.find((s) => norm(s.name) === t)?.id ??
    live.find((s) => norm(s.name).startsWith(t))?.id ??
    live.find((s) => norm(s.name).includes(t))?.id ??
    null
  );
}

export function matchPerson(token: string | null, people: Pick<Person, "id" | "name" | "deleted_at">[]): string | null {
  if (!token) return null;
  const t = norm(token);
  const live = people.filter((p) => !p.deleted_at);
  return (
    live.find((p) => norm(p.name) === t)?.id ??
    live.find((p) => norm(p.name.split(" ")[0]) === t)?.id ??
    live.find((p) => norm(p.name).startsWith(t))?.id ??
    null
  );
}

/** Fields for a task create op from a parsed quick-add. */
export function quickAddFields(q: QuickAddResult, spaceId: string | null, personId: string | null, tz: string): Record<string, unknown> {
  const f: Record<string, unknown> = { title: q.title || "Untitled" };
  if (spaceId) f.space_id = spaceId;
  if (q.priority) f.priority = q.priority;
  if (q.estimateMin !== null) f.estimate_min = q.estimateMin;
  if (q.points !== null) f.story_points = q.points;
  if (personId) f.assignee_person_id = personId;
  if (q.date) Object.assign(f, dueToIso(q.date.date, q.date.time, tz));
  return f;
}
