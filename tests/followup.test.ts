import { describe, expect, it } from "vitest";
import { ask, followUpText, looksDone, looksDoneQuote, looksHinglish, needsFollowUp, promiseOf, whatsappLink, whatsappNumber } from "@/lib/followUp";
import type { Commitment } from "@/lib/types";

const tz = "Asia/Kolkata";
const now = new Date("2026-12-15T04:00:00Z");
const late = "2026-12-10T18:29:00Z", ahead = "2026-12-20T18:29:00Z";

describe("follow-up messages (FR-CMT-6)", () => {
  it("turns the title into what it asks for", () => {
    expect(ask("Priya to send the revised quote", "Priya Sharma")).toEqual({ verb: "send the revised quote", topic: "send the revised quote" });
    expect(ask("Rahul to share the logs", "Priya").verb).toBeNull();
    expect(ask("Follow up with Rahul on the Q3 invoice", "Rahul").topic).toBe("the Q3 invoice");
    expect(ask("Waiting on Priya: the PO", "Priya").topic).toBe("the PO");
  });
  it("says what, whose and when, friendly or firm", () => {
    const x = { what: "Priya to send the revised quote", due_at: late, direction: "owed" as const, person: "Priya Sharma" };
    expect(followUpText(x, "friendly", "en", tz, now)).toMatch(/^Hi Priya, just checking in: were you able to send the revised quote\? It was due .*10 Dec/);
    expect(followUpText(x, "firm", "en", tz, now)).toMatch(/could you please send the revised quote today\?/);
    expect(followUpText({ ...x, due_at: ahead }, "friendly", "en", tz, now)).toMatch(/It is due/);
    expect(followUpText(x, "friendly", "hi", tz, now)).toMatch(/ka kya update hai\?.*tak hona tha/);
    expect(followUpText({ ...x, person: null, due_at: null }, "friendly", "en", tz, now)).toBe("Hi, just following up on this: Priya to send the revised quote. Any update?");
  });
  it("tells the person you owe, without promising a new date", () => {
    const m = followUpText({ what: "Send the deck to Amit", due_at: late, direction: "owe", person: "Amit Rao" }, "friendly", "en", tz, now);
    expect(m).toMatch(/^Hi Amit, .*"send the deck to you"\. It was due .* running late/);
    expect(followUpText({ what: "Send the deck to C++ (x)", due_at: null, direction: "owe", person: "C++" }, "friendly", "en", tz, now)).toContain("still on my list");
  });
  it("answers Hinglish in Hinglish", () => {
    expect(looksHinglish("haan kal bhej dunga")).toBe(true);
    expect(looksHinglish("I will send it on Friday")).toBe(false);
  });
  it("opens the right chat", () => {
    expect(whatsappNumber("098765 43210")).toBe("919876543210");
    expect(whatsappNumber("+1 (415) 555-0100")).toBe("14155550100");
    expect(whatsappNumber("12345")).toBeNull();
    expect(whatsappLink("9876543210", "Hi & bye?")).toBe("https://wa.me/919876543210?text=Hi%20%26%20bye%3F");
    expect(whatsappLink(null, "Hi")).toBe("https://wa.me/?text=Hi");
  });
});

describe("when to follow up", () => {
  const t = { category: "waiting" as const, due_at: late, chase_on: null, tm_inbox: false, deleted_at: null };
  it("when it is late or its chase day has come, and not again for three days", () => {
    expect(needsFollowUp(t, null, tz, now)).toBe(true);
    expect(needsFollowUp({ ...t, due_at: ahead }, null, tz, now)).toBe(false);
    expect(needsFollowUp({ ...t, due_at: null, chase_on: "2026-12-15" }, null, tz, now)).toBe(true);
    expect(needsFollowUp({ ...t, category: "todo" }, null, tz, now)).toBe(false);
    expect(needsFollowUp(t, "2026-12-14T10:00:00Z", tz, now)).toBe(false);
    expect(needsFollowUp(t, "2026-12-12T10:00:00Z", tz, now)).toBe(true);
  });
  it("finds the promise a task carries", () => {
    const c = [{ id: "a", source_type: "manual", source_ref: null }, { id: "b", source_type: "task", source_ref: "t1" }] as Commitment[];
    expect(promiseOf("t1", c, [])?.id).toBe("b");
    expect(promiseOf("t2", c, [{ from_id: "a", to_id: "t2", kind: "delivers" }])?.id).toBe("a");
    expect(promiseOf("t3", c, [])).toBeNull();
  });
});

describe("looks done", () => {
  it("asks only about open tasks you have kept", () => {
    const t = { tags: ["maybe-done"], category: "todo" as const, tm_inbox: false, deleted_at: null };
    expect(looksDone([t, { ...t, category: "done" as const }, { ...t, tm_inbox: true }, { ...t, tags: [] }])).toEqual([t]);
  });
  it("shows the last words behind it", () => {
    expect(looksDoneQuote('Send the PO\n[Sat 24 Oct] Priya: "any update"\n[Sun 25 Oct] Priya: "got it, thanks" - maybe done?')).toBe('Sun 25 Oct · Priya: "got it, thanks"');
    expect(looksDoneQuote("nothing")).toBeNull();
  });
});
