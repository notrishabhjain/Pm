import { describe, expect, it } from "vitest";
import { fromScheduler, hmacHex, isSafeUrl, sha256Hex } from "@shared/net";
import { allowedByScopes, checkCommitment, checkInbox, checkTask, limitParam, route } from "@shared/api";
import { elapsed, krProgress, objectiveProgress, pace, quarterOf } from "@/lib/okr";
import { appetiteUse, betScope, cycleClock, hillPhase, hillPoint, nextCycle } from "@/lib/shapeup";
import type { Bet, KeyResult, Objective, Sprint, Task } from "@/lib/types";

const base = { owner: "u", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", deleted_at: null, row_version: 1 };
const task = (o: Partial<Task>): Task => ({
  ...base, id: "t", space_id: null, parent_task_id: null, item_type: "task", title: "x", notes: null, work_kind: "task", kind_source: "auto", status_id: null, category: "todo",
  priority: "P2", due_at: null, due_has_time: false, start_at: null, reminder_at: null, estimate_min: null, story_points: null, rank: "a",
  sprint_id: null, deliverable_id: null, phase_id: null, assignee_person_id: null, waiting_person_id: null, waiting_reason: null, chase_on: null,
  recurrence_rule: null, recurrence_spawned_id: null, tags: [], area: null, planned_for: null, focus_on: null, focus_rank: null, source_type: "pm",
  source_label: null, evidence: null, tm_recurrence: null, tm_matter_id: null, started_at: null, done_at: null, last_touched_at: "2026-12-14T00:00:00Z",
  reschedule_count: 0, custom: {}, block_start: null, block_min: null, routine_id: null, bet_id: null, key_result_id: null, ...o,
});
const kr = (o: Partial<KeyResult>): KeyResult => ({
  ...base, id: "k", objective_id: "o", title: "KR", measure: "tasks", start_value: 0, target_value: null, current_value: null, unit: null, rank: "a", ...o,
});
const objective = (o: Partial<Objective> = {}): Objective => ({
  ...base, id: "o", space_id: null, title: "O", why: null, period_start: "2026-10-01", period_end: "2026-12-31", status: "active", score: null, rank: "a", ...o,
});
const sprint = (o: Partial<Sprint>): Sprint => ({
  ...base, id: "s", space_id: "sp", name: "C", goal: null, start_on: null, end_on: null, capacity_points: null, status: "planned",
  committed_points: null, completed_points: null, closed_at: null, retro: null, retro_items: [], review_notes: null, kind: "cycle", ...o,
} as Sprint);
const bet = (o: Partial<Bet>): Bet => ({
  ...base, id: "b", space_id: "sp", cycle_id: null, title: "Bet", problem: null, solution: null, rabbit_holes: null, no_gos: null,
  appetite_weeks: 2, status: "bet", hill: 0, rank: "a", breaker_note: null, ...o,
});

describe("shared network helpers", () => {
  it("refuses private and non-https hosts", () => {
    for (const u of ["https://example.com/x", "https://integrate.api.nvidia.com/v1/chat/completions", "https://openrouter.ai/api/v1"]) expect(isSafeUrl(u), u).toBe(true);
    for (const u of ["http://example.com", "https://localhost/x", "https://localhost./x", "https://10.0.0.1/", "https://[::1]/", "https://db.internal/", "https://db.internal./",
      "https://2130706433/", "https://intranet/", "https://127.0.0.1.nip.io/", "https://user:pw@example.com/", "nonsense"]) expect(isSafeUrl(u), u).toBe(false);
  });
  it("signs and hashes like Postgres", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await hmacHex("key", "The quick brown fox jumps over the lazy dog")).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });
  it("lets only the scheduler run the reminders", () => {
    const jwt = (role: string) => `x.${btoa(JSON.stringify({ role })).replace(/=+$/, "")}.y`;
    expect(fromScheduler("Bearer the-key", "the-key")).toBe(true);
    expect(fromScheduler(`Bearer ${jwt("service_role")}`, "another")).toBe(true);
    for (const a of [null, "", "Bearer ", `Bearer ${jwt("anon")}`, `Bearer ${jwt("authenticated")}`, "Bearer rubbish"]) expect(fromScheduler(a, "the-key"), String(a)).toBe(false);
  });
});

describe("REST API (FR-INT-3)", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  it("routes paths and verbs", () => {
    expect(route("GET", "/functions/v1/api/v1/tasks")).toEqual({ ok: true, route: { method: "GET", resource: "tasks", id: undefined, scope: "read" } });
    expect(route("PATCH", `/api/v1/tasks/${id}`)).toMatchObject({ ok: true, route: { id, scope: "write" } });
    expect(route("DELETE", `/v1/commitments/${id}`)).toMatchObject({ ok: false, status: 405 });
    expect(route("GET", "/v1/tasks/abc")).toMatchObject({ ok: false, status: 400 });
    expect(route("GET", "/v1/secrets")).toMatchObject({ ok: false, status: 404 });
    expect(route("POST", "/v1/inbox")).toMatchObject({ ok: true });
  });
  it("checks scopes", () => {
    expect(allowedByScopes(["read"], "read")).toBe(true);
    expect(allowedByScopes(["read"], "write")).toBe(false);
    expect(allowedByScopes(["write"], "read")).toBe(true);
  });
  it("checks bodies field by field", () => {
    expect(checkTask({ title: "Write PRD", priority: "P1", due_at: "2026-12-20T10:00:00Z" }, true).ok).toBe(true);
    expect(checkTask({ notes: "x" }, true)).toEqual({ ok: false, error: "title is required" });
    expect(checkTask({ title: "x", owner: "someone" }, true)).toEqual({ ok: false, error: "not writable: owner" });
    expect(checkTask({ category: "finished" }, false).ok).toBe(false);
    expect(checkTask({ space_id: "abc" }, false).ok).toBe(false);
    expect(checkTask({}, false).ok).toBe(false);
    expect(checkCommitment({ direction: "owe", what: "Send deck" }, true).ok).toBe(true);
    expect(checkCommitment({ direction: "maybe", what: "x" }, true).ok).toBe(false);
    expect(checkInbox({ text: "  idea  " })).toEqual({ ok: true, fields: { text: "idea", source: "api" } });
    expect(limitParam("9999")).toBe(500);
    expect(limitParam("abc")).toBe(100);
    expect(limitParam(null)).toBe(100);
  });
});

describe("OKRs (FR-MTH-11)", () => {
  const tasks = [task({ id: "1", key_result_id: "k", category: "done" }), task({ id: "2", key_result_id: "k" }), task({ id: "3", key_result_id: "k" }),
    task({ id: "4", key_result_id: "k", category: "dropped" })];
  it("measures tasks and numbers, as the database does", () => {
    expect(krProgress(kr({}), tasks)).toBe(0.333);
    expect(krProgress(kr({ measure: "number", start_value: 10, target_value: 20, current_value: 15 }), [])).toBe(0.5);
    expect(krProgress(kr({ measure: "number", start_value: 100, target_value: 50, current_value: 75 }), [])).toBe(0.5);   // going down
    expect(krProgress(kr({ measure: "number", start_value: 0, target_value: 10, current_value: 20 }), [])).toBe(1);
    expect(krProgress(kr({ measure: "number", start_value: 0, target_value: null }), [])).toBe(0);
  });
  it("averages key results and judges pace", () => {
    const krs = [kr({ id: "k" }), kr({ id: "k2", measure: "number", start_value: 0, target_value: 4, current_value: 4 })];
    expect(objectiveProgress(objective(), krs, tasks)).toBe(0.667);
    expect(elapsed(objective(), "2026-11-15")).toBeCloseTo(0.5, 1);
    expect(pace(0.5, objective(), "2026-11-15")).toBe("on_track");
    expect(pace(0.8, objective(), "2026-11-15")).toBe("ahead");
    expect(pace(0.3, objective(), "2026-11-15")).toBe("behind");
    expect(pace(0.1, objective(), "2026-11-15")).toBe("at_risk");
    expect(pace(0, objective(), "2026-09-01")).toBe("not_started");
    expect(pace(0, objective({ status: "closed" }), "2026-11-15")).toBe("closed");
  });
  it("knows the quarter", () => {
    expect(quarterOf("2026-12-16")).toEqual({ start: "2026-10-01", end: "2026-12-31", label: "Q4 2026" });
    expect(quarterOf("2028-02-10")).toEqual({ start: "2028-01-01", end: "2028-03-31", label: "Q1 2028" });
  });
});

describe("Shape Up (FR-MTH-11)", () => {
  it("plans the next cycle after the last cool-down", () => {
    expect(nextCycle([], "2026-12-16")).toEqual({ start: "2026-12-16", end: "2027-01-26", coolStart: "2027-01-27", coolEnd: "2027-02-09", number: 1 });
    const done = [sprint({ id: "c1", start_on: "2026-11-01", end_on: "2026-12-12" }), sprint({ id: "d1", kind: "cooldown", start_on: "2026-12-13", end_on: "2026-12-26" })];
    expect(nextCycle(done, "2026-12-16")).toMatchObject({ start: "2026-12-27", number: 2 });
  });
  it("tells the week and days left", () => {
    const c = { start_on: "2026-12-01", end_on: "2027-01-11" };
    expect(cycleClock(c, "2026-12-16")).toEqual({ week: 3, weeks: 6, daysLeft: 26, started: true, over: false });
    expect(cycleClock(c, "2027-01-12")).toMatchObject({ over: true, daysLeft: 0, week: 6 });
    expect(cycleClock({ start_on: null, end_on: null }, "2026-12-16")).toBeNull();
  });
  it("adds up appetite and scope", () => {
    const cycle = { id: "c", start_on: "2026-12-01", end_on: "2027-01-11" };
    const bets = [bet({ id: "1", cycle_id: "c", appetite_weeks: 6 }), bet({ id: "2", cycle_id: "c", appetite_weeks: 2 }), bet({ id: "3", cycle_id: "c", status: "dropped", appetite_weeks: 6 })];
    expect(appetiteUse(bets, cycle)).toEqual({ weeks: 8, length: 6, over: true });
    expect(betScope(bet({ id: "b" }), [task({ id: "1", bet_id: "b", category: "done" }), task({ id: "2", bet_id: "b" }), task({ id: "3", bet_id: "x" })])).toEqual({ done: 1, total: 2 });
  });
  it("places work on the hill", () => {
    expect([0, 20, 50, 80, 100].map(hillPhase)).toEqual(["start", "uphill", "top", "downhill", "done"]);
    const top = hillPoint(50, 200, 100);
    expect(top.y).toBeLessThan(hillPoint(10, 200, 100).y);
    expect(hillPoint(0, 200, 100)).toEqual({ x: 12, y: 88 });
  });
});
