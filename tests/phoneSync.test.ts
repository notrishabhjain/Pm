import { describe, expect, it } from "vitest";
import { ago, syncSummary } from "@/lib/syncText";

const base = { connected: true, paused: false, waiting: 0, last_phone_sync: null };

describe("syncSummary", () => {
  it("says so when nothing moved", () => {
    expect(syncSummary(base)).toBe("Everything on this side is in sync.");
  });
  it("lists what moved, with plurals", () => {
    expect(syncSummary({ ...base, sent: 1, received: 2, queued: 1 }))
      .toBe("Synced: 2 updates from the phone, 1 sent to the phone, 1 new task queued for the phone.");
  });
  it("mentions what the phone still has to pick up", () => {
    expect(syncSummary({ ...base, queued: 2, waiting: 2 })).toContain("2 waiting for the phone");
  });
});

describe("ago", () => {
  const now = Date.parse("2026-12-16T10:00:00Z");
  it("handles never, bad input and recent times", () => {
    expect(ago(null, now)).toBe("never");
    expect(ago("nope", now)).toBe("never");
    expect(ago("2026-12-16T09:59:40Z", now)).toBe("just now");
    expect(ago("2026-12-16T09:56:00Z", now)).toBe("4 min ago");
    expect(ago("2026-12-16T07:00:00Z", now)).toBe("3 h ago");
    expect(ago("2026-12-13T10:00:00Z", now)).toBe("3 d ago");
  });
});
