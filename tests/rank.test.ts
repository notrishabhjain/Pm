import { describe, expect, it } from "vitest";
import { rankBetween, rankForIndex, rerank, hasTies } from "@/lib/rank";

describe("fractional ranks", () => {
  it("always lands strictly between", () => {
    let lo = "a";
    let hi = "b";
    for (let i = 0; i < 200; i++) {
      const m = rankBetween(lo, hi);
      expect(m > lo && m < hi).toBe(true);
      expect(m.endsWith("0")).toBe(false);
      if (i % 2) lo = m; else hi = m;
    }
  });
  it("before the first and after the last", () => {
    const first = rankBetween(null, "a");
    expect(first < "a" && first.length > 0).toBe(true);
    expect(rankBetween("z", null) > "z").toBe(true);
    expect(rankBetween(null, null).length).toBeGreaterThan(0);
  });
  it("random insertions keep order", () => {
    const list: string[] = [];
    for (let i = 0; i < 300; i++) {
      const idx = Math.floor(Math.random() * (list.length + 1));
      const r = rankBetween(list[idx - 1] ?? null, list[idx] ?? null);
      list.splice(idx, 0, r);
    }
    const sorted = [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(list).toEqual(sorted);
    expect(new Set(list).size).toBe(list.length);
  });
  it("rerank spreads evenly and fixes ties", () => {
    const r = rerank(500);
    expect(hasTies(r.map((rank) => ({ rank })))).toBe(false);
    expect(r.every((k) => k.length === r[0].length && !k.endsWith("0"))).toBe(true);
    expect(hasTies([{ rank: "a" }, { rank: "a" }])).toBe(true);
    expect(rankForIndex([{ rank: "a" }, { rank: "c" }], 1) > "a").toBe(true);
  });
});
