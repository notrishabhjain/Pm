import { describe, expect, it } from "vitest";
import { actionById, buildMessages, checkReply, prepareRequest } from "../supabase/functions/_shared/ai";
import { buildRequest, proposalsToOps } from "../src/lib/ai/context";
import type { Data } from "../src/lib/data/store";
import { dueToIso } from "../src/lib/dates";

const b = (id: string) => ({ id, owner: "u", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", deleted_at: null, row_version: 1 });
const space = (id: string, name: string, never = false) => ({ ...b(id), name, kind: "project", methodology: "scrum", status: "active", health: "green", goal: null, start_date: null, target_date: null, rank: "a", colour: "#000", icon: null, tm_sync: true, never_send_ai: never, archived_at: null });
const task = (id: string, title: string, space_id: string | null) => ({
  ...b(id), space_id, parent_task_id: null, item_type: "task", title, notes: null, status_id: null, category: "todo", priority: "P2", due_at: null, due_has_time: false,
  start_at: null, reminder_at: null, estimate_min: null, story_points: null, rank: "a", sprint_id: null, deliverable_id: null, phase_id: null, assignee_person_id: null,
  waiting_person_id: null, waiting_reason: null, chase_on: null, recurrence_rule: null, recurrence_spawned_id: null, tags: [], area: null, planned_for: null, focus_on: null,
  focus_rank: null, source_type: "pm", source_label: null, evidence: null, tm_recurrence: null, tm_matter_id: null, started_at: null, done_at: null,
  last_touched_at: "2026-12-10T00:00:00Z", reschedule_count: 0,
});

const data = {
  profile: { time_zone: "Asia/Kolkata", focus_size: 5, working_hours: { start: "09:30", end: "18:30", days: [1] }, ai_redact: true },
  spaces: [space("s-pay", "Payments"), space("s-health", "Health", true)],
  statuses: [{ ...b("st-todo"), space_id: "s-pay", name: "To do", category: "todo", position: 0, wip_limit: null }, { ...b("st-done"), space_id: "s-pay", name: "Done", category: "done", position: 1, wip_limit: null }],
  tasks: [task("t-1", "Call Asha on 9876543210", null), task("t-2", "Blood test", "s-health"), task("t-3", "Spec review", "s-pay")],
  commitments: [], deliverables: [], people: [{ ...b("p-1"), name: "Asha Rao", organisation: null, role: null, email: null, phone: null, notes: null, importance: "key" }],
  projectPeople: [], sprints: [], phases: [], raid: [], decisions: [], notes: [], updates: [], inbox: [], links: [], savedViews: [], reportTemplates: [],
  notifications: [], tmLinks: [], reviews: [],
} as unknown as Data;

describe("AI context (FR-AI-4, FR-AI-7)", () => {
  it("uses short refs and leaves never-send spaces out of what is sent", () => {
    const { req, refs } = buildRequest("command", data, { input: "what is open?" });
    expect(req.items.every((i) => /^[a-z]+\d+$/.test(i.ref))).toBe(true);
    const prepared = prepareRequest(req, ["s-health"], true);
    const text = buildMessages(actionById("command")!, prepared).user;
    expect(text).toContain("Spec review");
    expect(text).not.toContain("Blood test");
    expect(text).not.toContain("Health");
    expect(text).toContain("[phone]");
    expect(text).not.toContain("t-3"); // real ids never leave
    expect(refs.known().length).toBeGreaterThan(0);
  });

  it("turns accepted proposals back into ops with real ids", () => {
    const { req, refs } = buildRequest("inbox_triage", data);
    const taskRef = req.items.find((i) => i.title === "Call Asha on 9876543210")!.ref;
    const spaceRef = req.items.find((i) => i.name === "Payments")!.ref;
    const reply = checkReply(actionById("inbox_triage")!, {
      answer: "", citations: [],
      proposals: [
        { op: "update", entity: "task", ref: taskRef, fields: { space_id: spaceRef, priority: "P1", due_at: "2026-12-20" }, reason: "mentions payments" },
        { op: "update", entity: "task", ref: "t99", fields: { priority: "P0" }, reason: "made up" },
      ],
    }, new Set(refs.known()));
    expect(reply.proposals).toHaveLength(1);
    expect(reply.dropped[0].why).toMatch(/unknown ref/);
    const ops = proposalsToOps(reply.proposals, refs, data);
    expect(ops).toHaveLength(1);
    const op = ops[0] as { op: string; id: string; fields: Record<string, unknown> };
    expect(op.id).toBe("t-1");
    expect(op.fields.space_id).toBe("s-pay");
    expect(op.fields.status_id).toBe("st-todo");
    expect(op.fields.due_at).toBe(dueToIso("2026-12-20", null, "Asia/Kolkata").due_at);
    expect(op.fields.due_has_time).toBe(false);
    expect(op.fields._reason).toBe("mentions payments");
  });

  it("creates a person for a commitment that names someone new", () => {
    const { refs } = buildRequest("commitments_extract", data, { source: "Vikram will share the load test by Friday" });
    const ops = proposalsToOps([{ op: "create", entity: "commitment", fields: { direction: "owed", what: "Share load test", person_name: "Vikram" }, reason: "", quote: "Vikram will share the load test" }], refs, data);
    expect(ops.map((o) => o.entity)).toEqual(["person", "commitment"]);
    const c = ops[1] as { fields: Record<string, unknown> };
    expect(c.fields.person_id).toBe((ops[0] as { id: string }).id);
    expect(c.fields.source_quote).toBe("Vikram will share the load test");
    // an existing person is reused, not duplicated
    const again = proposalsToOps([{ op: "create", entity: "commitment", fields: { direction: "owe", what: "x", person_name: "asha rao" }, reason: "" }], refs, data);
    expect(again).toHaveLength(1);
    expect((again[0] as { fields: Record<string, unknown> }).fields.person_id).toBe("p-1");
  });
});
