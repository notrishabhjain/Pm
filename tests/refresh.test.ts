import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refresher, tablesTouched } from "../src/lib/data/refresh";

describe("reading only what changed", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const make = (read = vi.fn(async (t: string[]) => ({ tables: t }) as Record<string, unknown>)) => {
    const merge = vi.fn(), all = vi.fn(), state = { busy: false };
    return { read, merge, all, state, r: new Refresher({ read, merge, all, busy: () => state.busy }) };
  };

  it("a task change touches its phone link, promise and person, not all 33 tables", () => {
    expect([...tablesTouched([{ entity: "task" }])].sort()).toEqual(["pm_commitment", "pm_person", "pm_task", "pm_tm_link"]);
    expect([...tablesTouched([{ entity: "note" }])]).toEqual(["pm_note"]);
  });
  it("reads a burst once", async () => {
    const { r, read, merge } = make();
    r.mark(["pm_task"]); r.mark(["pm_task", "pm_note"]);
    await vi.advanceTimersByTimeAsync(500);
    expect(read.mock.calls).toEqual([[["pm_task", "pm_note"]]]);
    expect(merge).toHaveBeenCalledTimes(1);
  });
  it("does not wait for ever while changes keep coming", async () => {
    const { r, read } = make();
    for (let i = 0; i < 12; i++) { r.mark(["pm_task"]); await vi.advanceTimersByTimeAsync(200); }
    expect(read).toHaveBeenCalled();
  });
  it("throws away an answer a write overtook, and asks again", async () => {
    let answer: (v: Record<string, unknown>) => void = () => {};
    const read = vi.fn((_t: string[]) => new Promise<Record<string, unknown>>((ok) => { answer = ok; }));
    const { r, merge } = make(read as never);
    r.mark(["pm_task"]);
    await vi.advanceTimersByTimeAsync(500);
    r.writeStarted();
    answer({ tasks: "old" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(merge).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
    r.writeEnded();
    await vi.advanceTimersByTimeAsync(1000);
    answer({ tasks: "new" });
    await vi.advanceTimersByTimeAsync(0);
    expect(merge.mock.calls).toEqual([[{ tasks: "new" }]]);
  });
  it("reads everything when a partial read fails", async () => {
    const { r, all } = make(vi.fn(async () => { throw new Error("offline"); }));
    r.mark(["pm_task"]);
    await vi.advanceTimersByTimeAsync(500);
    expect(all).toHaveBeenCalledTimes(1);
  });
});
