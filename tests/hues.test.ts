import { describe, expect, it } from "vitest";
import { HUES, hueOf } from "@/lib/hues";

describe("project colours", () => {
  it("keeps each of the six colours as itself", () => {
    for (const h of HUES) expect(hueOf(h.hex)).toBe(h.id);
  });
  it("shows a colour saved before the design system as its nearest colour", () => {
    expect(hueOf("#4f46e5")).toBe("indigo");
    expect(hueOf("#16a34a")).toBe("green");
  });
  it("copes with a missing or broken colour", () => {
    expect(() => [hueOf(null), hueOf(""), hueOf("nonsense")]).not.toThrow();
  });
});
