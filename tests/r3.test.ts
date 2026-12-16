import { describe, expect, it } from "vitest";
import { findUrls, fromGithub, fromJira, fromLinear, isSafeUrl, isSignInTitle, parseLink, titleFromHtml } from "@shared/links";
import { emailToInboxText, hmacHex, parseEmail, parseSlackShortcut, sha256Hex, stripReply, verifySlack } from "@shared/inbound";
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

describe("link previews (FR-INT-1)", () => {
  it("finds https links, trims punctuation, de-duplicates", () => {
    expect(findUrls("see https://github.com/a/b/pull/3. and https://github.com/a/b/pull/3, also http://x.com")).toEqual(["https://github.com/a/b/pull/3"]);
  });
  it("refuses private and non-https hosts", () => {
    expect(isSafeUrl("https://example.com/x")).toBe(true);
    for (const u of ["http://example.com", "https://localhost/x", "https://10.0.0.1/", "https://[::1]/", "https://db.internal/", "nonsense"]) expect(isSafeUrl(u)).toBe(false);
  });
  it("recognises each provider", () => {
    expect(parseLink("https://github.com/acme/app/pull/42")).toMatchObject({ provider: "github", kind: "pull", number: 42, key: "acme/app#42" });
    expect(parseLink("https://github.com/acme/app/issues/7")).toMatchObject({ provider: "github", kind: "issue" });
    expect(parseLink("https://github.com/acme/app")).toMatchObject({ provider: "github", kind: "repo" });
    expect(parseLink("https://linear.app/acme/issue/eng-12/fix-it")).toMatchObject({ provider: "linear", key: "ENG-12" });
    expect(parseLink("https://acme.atlassian.net/browse/PAY-301")).toMatchObject({ provider: "jira", key: "PAY-301", host: "acme.atlassian.net" });
    expect(parseLink("https://acme.atlassian.net/jira/software/projects/PAY/boards/1?selectedIssue=PAY-9")).toMatchObject({ provider: "jira", key: "PAY-9" });
    expect(parseLink("https://docs.google.com/spreadsheets/d/abc/edit")).toMatchObject({ provider: "gdocs", kind: "sheet" });
    expect(parseLink("https://example.com/a")).toMatchObject({ provider: "web" });
  });
  it("maps provider answers to one shape", () => {
    const pr = parseLink("https://github.com/acme/app/pull/42");
    expect(fromGithub(pr, { title: "Add X", state: "closed", merged_at: "2026-12-01" })).toMatchObject({ ok: true, title: "Add X", state: "merged" });
    expect(fromGithub(pr, { title: "WIP", state: "open", draft: true }).state).toBe("draft");
    const lin = parseLink("https://linear.app/acme/issue/ENG-1");
    expect(fromLinear(lin, { data: { issue: { title: "T", state: { name: "In Progress" }, assignee: { name: "Ana" } } } })).toMatchObject({ ok: true, state: "In Progress", detail: "ENG-1 · Ana" });
    expect(fromLinear(lin, { data: { issue: null } }).ok).toBe(false);
    const j = parseLink("https://acme.atlassian.net/browse/PAY-1");
    expect(fromJira(j, { key: "PAY-1", fields: { summary: "S", status: { name: "Done" }, assignee: null } })).toMatchObject({ ok: true, title: "S", state: "Done", detail: "PAY-1" });
  });
  it("reads a page title and spots sign-in pages", () => {
    expect(titleFromHtml(`<meta property="og:title" content="Roadmap &amp; plan"><title>x</title>`)).toBe("Roadmap & plan");
    expect(titleFromHtml("<title>\n Q1 plan - Google Docs </title>")).toBe("Q1 plan");
    expect(isSignInTitle("Sign in")).toBe(true);
    expect(isSignInTitle("Q1 plan")).toBe(false);
  });
});

describe("inbound capture (FR-INT-2)", () => {
  it("reads each provider's email shape", () => {
    expect(parseEmail({ From: "Boss <boss@co.com>", Subject: "Fwd: Budget", TextBody: "Please do it", MessageID: "m1" }))
      .toEqual({ from: "Boss <boss@co.com>", subject: "Fwd: Budget", text: "Please do it", messageId: "m1" });
    expect(parseEmail({ from: "a@b.com", subject: "S", "body-plain": "Hi", "Message-Id": "<x@y>" })?.messageId).toBe("<x@y>");
    expect(parseEmail({ type: "email.received", data: { from: { email: "a@b.com", name: "A" }, subject: "S", html: "<p>Hello</p><br>there" } }))
      .toMatchObject({ from: "A <a@b.com>", text: "Hello\n\nthere" });
    expect(parseEmail({ subject: "no sender" })).toBeNull();
  });
  it("keeps what was written and drops the thread and signature", () => {
    expect(stripReply("Do this by Friday\n\nOn Mon, Dec 14, 2026 at 9:00 AM Boss wrote:\n> old")).toBe("Do this by Friday");
    expect(stripReply("Thanks\n-- \nMe\nTitle")).toBe("Thanks");
    expect(emailToInboxText({ from: "a", subject: "RE: Fwd: Launch", text: "Ship it" })).toBe("Launch\n\nShip it");
  });
  it("verifies Slack signatures and refuses old ones", async () => {
    const now = 1_765_000_000_000;
    const ts = String(Math.floor(now / 1000));
    const body = "payload=%7B%7D";
    const sig = "v0=" + (await hmacHex("secret", `v0:${ts}:${body}`));
    expect(await verifySlack("secret", ts, body, sig, now)).toBe(true);
    expect(await verifySlack("other", ts, body, sig, now)).toBe(false);
    expect(await verifySlack("secret", ts, body + "x", sig, now)).toBe(false);
    expect(await verifySlack("secret", ts, body, sig, now + 301_000)).toBe(false);
    expect(await verifySlack("secret", null, body, sig, now)).toBe(false);
  });
  it("hashes like Postgres sha256()", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("turns a message shortcut into an Inbox item", () => {
    const c = parseSlackShortcut({
      type: "message_action", channel: { id: "C1" }, team: { domain: "acme" }, user: { name: "me" }, response_url: "https://hooks.slack.com/x",
      message: { ts: "1700000000.000200", text: "<@U1|ana> see <https://x.com|the doc> &amp; <#C2|eng>" },
    });
    expect(c).toEqual({ text: "@ana see the doc (https://x.com) & #eng", url: "https://acme.slack.com/archives/C1/p1700000000000200", ref: "C1:1700000000.000200", user: "me", responseUrl: "https://hooks.slack.com/x" });
    expect(parseSlackShortcut({ type: "shortcut" })).toBeNull();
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
