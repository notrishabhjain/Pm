import { describe, expect, it } from "vitest";
import { describeFilled, isThin, onlyBlanks } from "../src/lib/enrichRules";
import { detailLine, firstLine, statusNote } from "../src/lib/taskDisplay";
import { cutOff, errorSnippet, readReply, shapes, thinkingExtras } from "../supabase/functions/_shared/providerShapes";
import { actionById, budgetFor, checkReply, quoteFound } from "../supabase/functions/_shared/ai";
import { buildRequest, proposalsToOps } from "../src/lib/ai/context";
import type { Data } from "../src/lib/data/store";
import type { Task } from "../src/lib/types";

const t = (over: Partial<Task> = {}): Task => ({
  id: "t1", title: "Send the deck", notes: null, category: "todo", priority: "P2", due_at: null, due_has_time: false, space_id: null, status_id: null,
  assignee_person_id: null, waiting_person_id: null, waiting_reason: null, tags: [], estimate_min: null, item_type: "task", work_kind: "task",
  kind_source: "auto", evidence: null, reason_line: null, deleted_at: null, ai_enriched_at: null, ...over,
} as unknown as Task);

describe("which tasks are worth asking the AI about", () => {
  it("a bare open task is thin; a described, asked, done or deleted one is not", () => {
    expect(isThin(t())).toBe(true);
    expect(isThin(t({ notes: "  " }))).toBe(true);
    expect(isThin(t({ notes: "Sent last year's version" }))).toBe(false);
    expect(isThin(t({ ai_enriched_at: "2026-12-01T00:00:00Z" }))).toBe(false);
    expect(isThin(t({ category: "done" }))).toBe(false);
    expect(isThin(t({ deleted_at: "2026-12-01T00:00:00Z" }))).toBe(false);
    expect(isThin(t({ item_type: "epic" }))).toBe(false);
  });
});

describe("what the AI may fill in: blanks only", () => {
  it("fills notes, type, priority, area and tags on a bare task", () => {
    const out = onlyBlanks(t(), { notes: " Share v3 with Asha ", work_kind: "deliverable", priority: "P1", space_id: "s1", status_id: "st1", tags: ["Deck", " Q4 ", "a", "b"], estimate_min: 29.6 });
    expect(out).toEqual({ notes: "Share v3 with Asha", work_kind: "deliverable", kind_source: "ai", priority: "P1", space_id: "s1", status_id: "st1", tags: ["deck", "q4", "a"], estimate_min: 30 });
  });
  it("never overwrites what you wrote or chose", () => {
    const mine = t({ notes: "mine", kind_source: "user", work_kind: "commitment", priority: "P0", due_at: "2026-12-20T00:00:00Z", space_id: "s9", assignee_person_id: "p1", tags: ["x"], estimate_min: 15 });
    expect(onlyBlanks(mine, { notes: "ai", work_kind: "deliverable", priority: "P3", due_at: "2026-12-30", space_id: "s1", assignee_person_id: "p2", tags: ["y"], estimate_min: 90 })).toEqual({});
  });
  it("an AI-set type may be refined, but P2 is the only priority that counts as unchosen", () => {
    expect(onlyBlanks(t({ kind_source: "ai", work_kind: "task" }), { work_kind: "followup" })).toMatchObject({ work_kind: "followup", kind_source: "ai" });
    expect(onlyBlanks(t({ priority: "P1" }), { priority: "P0" })).toEqual({});
    expect(onlyBlanks(t(), { priority: "P2" })).toEqual({});
  });
  it("a due date carries its time flag", () => {
    expect(onlyBlanks(t(), { due_at: "2026-12-20T04:30:00Z", due_has_time: true })).toEqual({ due_at: "2026-12-20T04:30:00Z", due_has_time: true });
  });
  it("describes what was filled", () => {
    expect(describeFilled(["notes", "work_kind", "kind_source", "priority"])).toBe("description, type and priority");
    expect(describeFilled(["notes"])).toBe("description");
    expect(describeFilled(["kind_source"])).toBe("nothing new");
  });
});

describe("the line under a task's title", () => {
  it("firstLine skips list marks and headings and cuts long text", () => {
    expect(firstLine("\n\n- [ ] Call the CA\nsecond")).toBe("Call the CA");
    expect(firstLine("## Plan\nx")).toBe("Plan");
    expect(firstLine("   ")).toBeNull();
    expect(firstLine("a".repeat(200), 20)).toBe(`${"a".repeat(19)}…`);
  });
  it("prefers the reason, then who it waits on, then notes, then the quote", () => {
    const base = { notes: null, evidence: null, waiting_reason: null, waiting_person_id: null, reason_line: null };
    expect(detailLine({ ...base, reason_line: "Due before audit" }, null)).toBe("Due before audit");
    expect(detailLine({ ...base, waiting_person_id: "p", waiting_reason: "sign-off" }, "Ravi")).toBe("Waiting on Ravi: sign-off");
    expect(detailLine({ ...base, waiting_person_id: "p" }, null)).toBe("Waiting on someone");
    expect(detailLine({ ...base, notes: "- Share v3\nmore" }, null)).toBe("Share v3");
    expect(detailLine({ ...base, evidence: "I will send it Friday" }, null)).toBe("“I will send it Friday”");
    expect(detailLine(base, null)).toBeNull();
  });
  it("only says a status when it adds something", () => {
    expect(statusNote({ category: "todo", status_id: null }, "To do")).toBeNull();
    expect(statusNote({ category: "done", status_id: null }, "Done")).toBeNull();
    expect(statusNote({ category: "doing", status_id: null }, "In review")).toBe("In review");
    expect(statusNote({ category: "doing", status_id: null }, "To do")).toBe("In progress");
    expect(statusNote({ category: "waiting", status_id: null }, undefined)).toBe("Waiting");
  });
});

describe("AI provider calls", () => {
  const o = { maxTokens: 1000, timeoutMs: 30_000, json: true };
  it("always caps the answer and asks for JSON first, with plainer fallbacks", () => {
    const s = shapes("llama-3.3-70b", o);
    expect(s[0]).toEqual({ max_tokens: 1000, response_format: { type: "json_object" } });
    expect(s.at(-1)).toEqual({});
    expect(s.some((x) => "max_completion_tokens" in x)).toBe(true);
  });
  it("turns reasoning down on thinking models only", () => {
    expect(shapes("openai/gpt-oss-120b", o)[0]).toMatchObject({ reasoning_effort: "low" });
    expect(shapes("llama-3.3-70b", o)[0]).not.toHaveProperty("reasoning_effort");
    expect(shapes("x", { ...o, json: false })[0]).not.toHaveProperty("response_format");
  });
  it("switches thinking off on Nemotron and Qwen3, with a plainer fallback", () => {
    const s = shapes("nvidia/nemotron-3.5-super-vl-120b-a12b", o);
    expect(s[0]).toMatchObject({ chat_template_kwargs: { enable_thinking: false }, response_format: { type: "json_object" } });
    expect(s.some((x) => !("chat_template_kwargs" in x) && x.max_tokens === 1000)).toBe(true);
    expect(thinkingExtras("qwen/qwen3-32b")).toEqual({ chat_template_kwargs: { enable_thinking: false } });
    expect(thinkingExtras("meta/llama-3.3-70b-instruct")).toEqual({});
  });
  it("reads null, list and reasoning-only answers without inventing one", () => {
    expect(readReply({ choices: [{ message: { content: null, reasoning_content: "Let me think..." }, finish_reason: "length" }] }))
      .toEqual({ text: "", finishReason: "length", thought: true });
    expect(readReply({ choices: [{ message: { content: [{ type: "text", text: "{\"a\":" }, { type: "text", text: "1}" }] } }] }).text).toBe('{"a":1}');
    expect(readReply({ choices: [{ message: { content: "", reasoning_content: ' {"proposals":[]} ' } }] }).text).toBe('{"proposals":[]}');
    expect(readReply({}).text).toBe("");
  });
  it("reads a readable reason out of an error body", () => {
    expect(errorSnippet('{"error":{"message":"Rate limit   reached for\\nmodel"}}')).toBe("Rate limit reached for model");
    expect(errorSnippet("<html>Bad gateway</html>")).toBe("<html>Bad gateway</html>");
    expect(errorSnippet("x".repeat(500))).toHaveLength(160);
  });
  it("gives each kind of call a sensible budget", () => {
    expect(budgetFor(null).maxTokens).toBeLessThan(200);
    expect(budgetFor(actionById("task_enrich")!).timeoutMs).toBeLessThanOrEqual(30_000);
    expect(budgetFor(actionById("command")!).maxTokens).toBeGreaterThan(budgetFor(actionById("task_enrich")!).maxTokens);
  });
});

describe("replies are read leniently, but quotes still have to be real", () => {
  it("accepts a proposal with the entity and op left out, and fields given flat", () => {
    const a = actionById("task_enrich")!;
    const r = checkReply(a, { proposals: [{ ref: "t1", notes: "Share v3", work_kind: "deliverable", reason: "a file" }] }, new Set(["t1"]));
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ op: "update", entity: "task", ref: "t1", fields: { notes: "Share v3", work_kind: "deliverable" } });
  });
  it("matches a quote despite case, curly quotes, dashes and edge punctuation", () => {
    expect(quoteFound("“She will send it Friday.”", "Asha said she will send it friday - promise")).toBe(true);
    expect(quoteFound("totally different", "Asha said she will send it")).toBe(false);
  });
});

const b = (id: string) => ({ id, owner: "u", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", deleted_at: null, row_version: 1 });
const data = {
  profile: { time_zone: "Asia/Kolkata", focus_size: 5, working_hours: { start: "09:30", end: "18:30", days: [1] }, ai_redact: true },
  spaces: [], statuses: [], people: [], projectPeople: [], commitments: [], deliverables: [], sprints: [], phases: [], raid: [], decisions: [], notes: [], updates: [],
  inbox: [], links: [], savedViews: [], reportTemplates: [], notifications: [], tmLinks: [], reviews: [],
  tasks: [
    { ...b("t-auto"), title: "Send the deck", category: "todo", priority: "P2", item_type: "task", tags: [], work_kind: "task", kind_source: "auto", space_id: null, last_touched_at: "2026-12-10T00:00:00Z", due_at: null, notes: null, evidence: null },
    { ...b("t-user"), title: "Send the RCA", category: "todo", priority: "P2", item_type: "task", tags: [], work_kind: "task", kind_source: "user", space_id: null, last_touched_at: "2026-12-10T00:00:00Z", due_at: null, notes: null, evidence: null },
  ],
} as unknown as Data;

describe("AI-proposed types", () => {
  it("are marked as set by AI, ignored when invalid, and never override your choice", () => {
    const { refs } = buildRequest("task_enrich", data, { focusIds: ["t-auto", "t-user"] });
    const [ra, ru] = ["t-auto", "t-user"].map((id) => refs.ref("task", id)!);
    const ops = proposalsToOps([
      { op: "update", entity: "task", ref: ra, fields: { work_kind: "deliverable" }, reason: "" },
      { op: "update", entity: "task", ref: ru, fields: { work_kind: "deliverable" }, reason: "" },
    ], refs, data) as { id: string; fields: Record<string, unknown> }[];
    const a = ops.find((o) => o.id === "t-auto");
    expect(a?.fields).toMatchObject({ work_kind: "deliverable", kind_source: "ai" });
    const u = ops.find((o) => o.id === "t-user");
    expect(u?.fields ?? {}).not.toHaveProperty("work_kind");
    const bad = proposalsToOps([{ op: "update", entity: "task", ref: ra, fields: { work_kind: "banana" }, reason: "" }], refs, data) as { fields?: Record<string, unknown> }[];
    expect(bad[0]?.fields ?? {}).not.toHaveProperty("work_kind");
  });
});

describe("cut-off JSON answers", () => {
  it("spots JSON the output limit cut short", () => {
    expect(cutOff('{"reasoning": "Keshav shares a Work Order PDF in a group; nobody', "length")).toBe(true);
    expect(cutOff('```json\n{"a": [1, 2', undefined)).toBe(true);
  });
  it("leaves whole answers and prose alone", () => {
    expect(cutOff('{"a":1}', "length")).toBe(false);
    expect(cutOff('{"a":', "stop")).toBe(false);
    expect(cutOff("Here is a summary", "length")).toBe(false);
  });
});
