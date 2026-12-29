import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOOK, readLook } from "@/lib/look";

const css = readFileSync("src/styles/look.css", "utf8");
const store = (value: string | null) => vi.stubGlobal("localStorage", { getItem: () => value });

describe("look", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("has colours or sizes for every choice on offer", () => {
    for (const k of ["colour", "text", "space"] as const) {
      // the first of these is what the page looks like with nothing chosen
      const usual = { colour: "plum", text: "medium", space: "compact" }[k];
      for (const [id] of LOOK[k]) if (id !== usual) expect(css).toContain(`[data-${k}="${id}"]`);
    }
  });
  it("starts with the usual look, and survives a broken or unknown choice", () => {
    const usual = { colour: "plum", text: "medium", space: "compact", theme: "system" };
    for (const saved of [null, "{broken", '{"colour":"neon"}']) { store(saved); expect(readLook()).toEqual(usual); }
    store('{"colour":"teal","text":"large"}');
    expect(readLook()).toEqual({ ...usual, colour: "teal", text: "large" });
  });
});
