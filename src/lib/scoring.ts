import { daysBetween, todayIn, toZoned, DEFAULT_TZ } from "./dates";
import type { Commitment, Link, Person, Priority, Space, Task } from "./types";

/**
 * Today suggestions (FR-PRI-3, SRS Scoring rules). Each suggestion carries a
 * one-line reason naming the two signals that contributed most.
 */
export const WEIGHTS = {
  overdue: 40,
  overduePerDay: 2,
  overdueMaxExtra: 20,
  dueToday: 30,
  dueSoon: 15,
  priority: { P0: 30, P1: 20, P2: 8, P3: 0 } as Record<Priority, number>,
  topProject: 10,
  blocksOthers: 10,
  slipped: 10,
  keyPerson: 5,
  stale: -15,
};

/**
 * FR-PRI-4: editable weights. Each signal's points are multiplied by its
 * weight (0 turns a signal off, 2 doubles it). Missing keys mean 1.
 */
export const WEIGHT_KEYS = [
  { key: "overdue", label: "Overdue" },
  { key: "due_today", label: "Due today" },
  { key: "due_soon", label: "Due in 3 days" },
  { key: "priority", label: "Priority" },
  { key: "top_project", label: "Top-3 project" },
  { key: "blocks", label: "Blocks other work" },
  { key: "slipped", label: "Slipped promises" },
  { key: "key_person", label: "Key person" },
  { key: "stale", label: "Untouched (lowers score)" },
] as const;
export type WeightKey = (typeof WEIGHT_KEYS)[number]["key"];
export type Weights = Partial<Record<string, number>>;

export interface Signal {
  key: string;
  label: string;
  points: number;
}

export interface Scored<T> {
  item: T;
  kind: "task" | "commitment";
  score: number;
  signals: Signal[];
  reason: string;
}

export interface ScoreContext {
  tz?: string;
  now?: Date;
  spaces: Pick<Space, "id" | "name" | "kind" | "status" | "rank" | "archived_at" | "deleted_at">[];
  links: Pick<Link, "from_id" | "to_id" | "kind" | "deleted_at">[];
  people: Pick<Person, "id" | "importance">[];
  /** open item ids, to know whether a "blocks" link points at open work */
  openIds: Set<string>;
  /** commitments linked to tasks, for slip counts */
  commitments?: Pick<Commitment, "id" | "slip_count" | "deleted_at">[];
  /** FR-PRI-4 multipliers per signal key */
  weights?: Weights | null;
}

function topProjectIds(spaces: ScoreContext["spaces"]): Set<string> {
  return new Set(
    spaces
      .filter((s) => s.kind === "project" && s.status === "active" && !s.archived_at && !s.deleted_at)
      .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
      .slice(0, 3)
      .map((s) => s.id),
  );
}

function dueSignals(dueIso: string | null, today: string, tz: string): Signal[] {
  if (!dueIso) return [];
  const due = toZoned(dueIso, tz).date;
  const diff = daysBetween(today, due);
  if (diff < 0) {
    const late = -diff;
    const extra = Math.min(WEIGHTS.overdueMaxExtra, WEIGHTS.overduePerDay * late);
    return [{ key: "overdue", label: `overdue ${late} day${late === 1 ? "" : "s"}`, points: WEIGHTS.overdue + extra }];
  }
  if (diff === 0) return [{ key: "due_today", label: "due today", points: WEIGHTS.dueToday }];
  if (diff <= 3) return [{ key: "due_soon", label: `due in ${diff} day${diff === 1 ? "" : "s"}`, points: WEIGHTS.dueSoon }];
  return [];
}

function weigh(signals: Signal[], weights?: Weights | null): Signal[] {
  if (!weights) return signals;
  return signals
    .map((x) => {
      const w = weights[x.key];
      return typeof w === "number" && Number.isFinite(w) ? { ...x, points: Math.round(x.points * Math.max(0, w)) } : x;
    })
    .filter((x) => x.points !== 0);
}

function finish<T>(item: T, kind: "task" | "commitment", raw: Signal[], weights?: Weights | null): Scored<T> {
  const signals = weigh(raw, weights);
  const score = signals.reduce((s, x) => s + x.points, 0);
  const top = signals.filter((s) => s.points > 0).sort((a, b) => b.points - a.points).slice(0, 2);
  const reason = top.length ? top.map((s) => s.label).join(", ") : signals.find((s) => s.points < 0)?.label ?? "";
  return { item, kind, score, signals, reason: reason.charAt(0).toUpperCase() + reason.slice(1) };
}

export function scoreTask(t: Task, ctx: ScoreContext, top = topProjectIds(ctx.spaces)): Scored<Task> {
  const tz = ctx.tz ?? DEFAULT_TZ;
  const now = ctx.now ?? new Date();
  const today = todayIn(tz, now);
  const s: Signal[] = [...dueSignals(t.due_at, today, tz)];
  const pp = WEIGHTS.priority[t.priority];
  if (pp) s.push({ key: "priority", label: `${t.priority} priority`, points: pp });
  if (t.space_id && top.has(t.space_id)) s.push({ key: "top_project", label: "top-3 project", points: WEIGHTS.topProject });
  if (ctx.links.some((l) => !l.deleted_at && l.kind === "blocks" && l.from_id === t.id && ctx.openIds.has(l.to_id))) {
    s.push({ key: "blocks", label: "blocks other work", points: WEIGHTS.blocksOthers });
  }
  const linkedCommitments = ctx.links.filter((l) => !l.deleted_at && (l.to_id === t.id || l.from_id === t.id)).map((l) => (l.to_id === t.id ? l.from_id : l.to_id));
  if ((ctx.commitments ?? []).some((c) => !c.deleted_at && linkedCommitments.includes(c.id) && c.slip_count >= 2)) {
    s.push({ key: "slipped", label: "commitment slipped twice", points: WEIGHTS.slipped });
  }
  const pid = t.waiting_person_id ?? t.assignee_person_id;
  if (pid && ctx.people.some((p) => p.id === pid && p.importance === "key")) {
    s.push({ key: "key_person", label: "key person", points: WEIGHTS.keyPerson });
  }
  if (!t.due_at && daysBetween(toZoned(t.last_touched_at, tz).date, today) >= 21) {
    s.push({ key: "stale", label: "untouched 3 weeks", points: WEIGHTS.stale });
  }
  return finish(t, "task", s, ctx.weights);
}

export function scoreCommitment(c: Commitment, ctx: ScoreContext, top = topProjectIds(ctx.spaces)): Scored<Commitment> {
  const tz = ctx.tz ?? DEFAULT_TZ;
  const today = todayIn(tz, ctx.now ?? new Date());
  const s: Signal[] = [...dueSignals(c.due_at, today, tz)];
  const pp = WEIGHTS.priority[c.priority];
  if (pp) s.push({ key: "priority", label: `${c.priority} priority`, points: pp });
  if (c.space_id && top.has(c.space_id)) s.push({ key: "top_project", label: "top-3 project", points: WEIGHTS.topProject });
  if (c.slip_count >= 2) s.push({ key: "slipped", label: `slipped ${c.slip_count} times`, points: WEIGHTS.slipped });
  if (c.person_id && ctx.people.some((p) => p.id === c.person_id && p.importance === "key")) {
    s.push({ key: "key_person", label: "key person", points: WEIGHTS.keyPerson });
  }
  return finish(c, "commitment", s, ctx.weights);
}

/** The five highest-scoring open items not already on Focus. */
export function suggest(
  tasks: Task[],
  commitments: Commitment[],
  ctx: ScoreContext,
  focusIds: Set<string>,
  limit = 5,
): Scored<Task | Commitment>[] {
  const top = topProjectIds(ctx.spaces);
  const scored: Scored<Task | Commitment>[] = [
    ...tasks
      .filter((t) => !t.deleted_at && (t.category === "todo" || t.category === "doing") && !focusIds.has(t.id) && t.item_type !== "epic")
      .map((t) => scoreTask(t, ctx, top)),
    ...commitments
      .filter((c) => !c.deleted_at && c.direction === "owe" && ["open", "at_risk", "renegotiated"].includes(c.status) && !focusIds.has(c.id))
      .map((c) => scoreCommitment(c, ctx, top)),
  ];
  return scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
