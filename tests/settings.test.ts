import { describe, expect, it } from "vitest";
import { searchSettings, SETTINGS_GROUPS } from "@/lib/settingsCatalog";

describe("settings", () => {
  it("lists every settings page once", () => {
    const ids = SETTINGS_GROUPS.flatMap((g) => g.pages.map((p) => p.id));
    expect([...ids].sort()).toEqual(["account", "ai", "data", "integrations", "look", "notifications", "profile", "sync"]);
  });

  it("finds a setting by everyday words", () => {
    expect(searchSettings("dark")[0].page).toBe("look");
    expect(searchSettings("api key").map((x) => x.page)).toContain("ai");
    expect(searchSettings("")).toEqual([]);
    expect(searchSettings("zzz")).toEqual([]);
  });
});
