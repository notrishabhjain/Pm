import type { Category, Priority } from "../types";

/**
 * TaskMind mapping, mirrored from the SQL functions pm_tm_* so the screens
 * can explain it and tests can pin it down. The database does the syncing.
 */
export type TmStatus = "ACTIVE" | "COMPLETED" | "ARCHIVED" | "DELETED";
export type TmPriority = "URGENT" | "HIGH" | "MEDIUM" | "LOW";

export function priorityOut(p: Priority): TmPriority {
  return ({ P0: "URGENT", P1: "HIGH", P2: "MEDIUM", P3: "LOW" } as const)[p];
}

export function priorityIn(p: string | null | undefined): Priority {
  switch ((p ?? "").toUpperCase()) {
    case "URGENT": return "P0";
    case "HIGH": return "P1";
    case "LOW": return "P3";
    default: return "P2";
  }
}

export const hasWaiting = (tags: string[]) => tags.some((t) => t.toLowerCase() === "waiting-on");
export const stripWaiting = (tags: string[]) => tags.filter((t) => t.toLowerCase() !== "waiting-on");

export function categoryIn(status: string, tags: string[], current: Category): Category {
  switch (status.toUpperCase()) {
    case "COMPLETED": return "done";
    case "ARCHIVED": return "dropped";
    case "DELETED": return current;
    default:
      if (hasWaiting(tags)) return "waiting";
      return current === "todo" || current === "doing" ? current : "todo";
  }
}

export function statusOut(category: Category, deleted: boolean): TmStatus {
  if (deleted) return "DELETED";
  if (category === "done") return "COMPLETED";
  if (category === "dropped") return "ARCHIVED";
  return "ACTIVE";
}

export function tagsOut(tmTags: string[], category: Category): string[] {
  const base = stripWaiting(tmTags);
  return category === "waiting" ? [...base, "waiting-on"] : base;
}

export const MAPPING_TABLE: { here: string; out: string; back: string }[] = [
  { here: "To do, Doing", out: "ACTIVE, no waiting-on tag", back: "ACTIVE keeps To do or Doing, otherwise To do" },
  { here: "Waiting", out: "ACTIVE with the waiting-on tag", back: "ACTIVE with waiting-on becomes Waiting" },
  { here: "Done", out: "COMPLETED", back: "COMPLETED becomes Done" },
  { here: "Dropped", out: "ARCHIVED", back: "ARCHIVED becomes Dropped" },
  { here: "Trash", out: "DELETED", back: "DELETED moves the task to Trash" },
];
