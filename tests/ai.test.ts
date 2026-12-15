import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { AI_ACTIONS, AI_MODULES, buildMessages, checkReply, extractJson, prepareRequest, redact, actionById } from "@shared/ai";

describe("AI in every module (SRS AI layer)", () => {
  it("every module registers at least one action", () => {
    for (const m of AI_MODULES) expect(AI_ACTIONS.some((a) => a.module === m), m).toBe(true);
    expect(AI_MODULES).toHaveLength(21);
  });
  it("action ids are unique", () => {
    expect(new Set(AI_ACTIONS.map((a) => a.id)).size).toBe(AI_ACTIONS.length);
  });
});

describe("context control (FR-AI-6)", () => {
  const req = {
    action: "command", input: "call me on +91 98765 43210 or asha@example.com",
    items: [
      { ref: "t1", type: "task", sid: "open", title: "Mail ravi@corp.in" },
      { ref: "t2", type: "task", sid: "secret", title: "Secret plan" },
      { ref: "s1", type: "space", sid: "secret", id: "secret", name: "Secret" },
    ],
  };
  it("drops never-send spaces and redacts", () => {
    const p = prepareRequest(req, ["secret"], true);
    expect(p.items.map((i) => i.ref)).toEqual(["t1"]);
    expect(p.items[0]).not.toHaveProperty("sid");
    expect(p.items[0].title).toBe("Mail [email]");
    expect(p.input).toBe("call me on [phone] or [email]");
  });
  it("redaction can be off", () => {
    expect(prepareRequest(req, [], false).input).toContain("asha@example.com");
  });
  it("redact leaves ordinary numbers", () => {
    expect(redact("Sprint 12 has 34 points, budget 1,20,000")).toBe("Sprint 12 has 34 points, budget 1,20,000");
  });
  it("the preview is the message", () => {
    const a = actionById("command")!;
    const m = buildMessages(a, prepareRequest(req, ["secret"], true));
    expect(m.user).toContain('"ref":"t1"');
    expect(m.user).not.toContain("Secret");
    expect(m.system).toContain(a.prompt);
  });
});

describe("reply checking (FR-AI-4, FR-AI-5)", () => {
  const extract = actionById("inbox_split")!;
  const source = "Asha said she will send the API spec by Friday. I need to book the venue.";
  it("keeps proposals whose quote is verbatim and drops the rest", () => {
    const r = checkReply(extract, {
      answer: "",
      proposals: [
        { op: "create", entity: "commitment", fields: { direction: "owed", what: "API spec", person_id: "p1" }, reason: "promise", quote: "she will send the API spec by Friday" },
        { op: "create", entity: "task", fields: { title: "Book venue" }, reason: "", quote: "book the venue for 200 people" },
        { op: "create", entity: "space", fields: { name: "x" }, reason: "" },
      ],
    }, new Set(["p1"]), source);
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0].fields).toMatchObject({ person_id: "p1" });
    expect(r.dropped.map((d) => d.why)).toEqual(["quote not found verbatim in the source", "entity space not allowed here"]);
  });
  it("updates need known refs; unknown fields vanish", () => {
    const r = checkReply(actionById("command")!, {
      proposals: [
        { op: "update", entity: "task", ref: "t9", fields: { title: "x" } },
        { op: "update", entity: "task", ref: "t1", fields: { sprint_id: "sp1", owner: "evil", rank: "z" } },
        { op: "update", entity: "task", ref: "t1", fields: { sprint_id: "sp404" } },
      ],
      citations: ["t1", "nope"],
    }, new Set(["t1", "sp1"]));
    expect(r.proposals).toEqual([{ op: "update", entity: "task", ref: "t1", fields: { sprint_id: "sp1" }, reason: "", quote: undefined }]);
    expect(r.citations).toEqual(["t1"]);
    expect(r.dropped).toHaveLength(2);
  });
  it("answer-only actions accept no proposals", () => {
    const r = checkReply(actionById("portfolio_attention")!, { answer: "ok", proposals: [{ op: "create", entity: "task", fields: { title: "x" } }] }, new Set());
    expect(r.proposals).toHaveLength(0);
    expect(r.answer).toBe("ok");
  });
  it("extracts JSON from fenced replies", () => {
    expect(extractJson('Sure!\n```json\n{"answer":"hi","proposals":[]}\n```')).toEqual({ answer: "hi", proposals: [] });
    expect(() => extractJson("no json here")).toThrow();
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe("one door per item (SRS Behaviour rules)", () => {
  it("the app never inserts into a table directly", () => {
    const offenders = walk(join(__dirname, "..", "src")).filter((f) => /\.from\([^)]*\)\s*\.(insert|upsert)\(/.test(readFileSync(f, "utf8")));
    // push subscriptions are device registrations, not items
    expect(offenders.filter((f) => !f.endsWith("push.ts"))).toEqual([]);
  });
  it("the app never writes TaskMind's tables", () => {
    const offenders = walk(join(__dirname, "..", "src")).filter((f) => /\.from\(["'](tasks|web_new_tasks|review_items)["']\)\s*\.(insert|upsert|update|delete)/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
  it("no AI provider is called from the browser (FR-AI-2, NFR-AI-1)", () => {
    const offenders = walk(join(__dirname, "..", "src")).filter((f) => /api\.anthropic\.com|api\.openai\.com|\/chat\/completions/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
