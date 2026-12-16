import type { Category, Methodology } from "./types";

/** Default workflows, vocabulary and tabs per methodology (FR-MTH-1). Mirrors pm_default_statuses(). */
export const DEFAULT_WORKFLOWS: Record<Methodology, { name: string; category: Category; wip?: number }[]> = {
  scrum: [
    { name: "To do", category: "todo" }, { name: "In progress", category: "doing" }, { name: "In review", category: "doing" },
    { name: "Blocked", category: "waiting" }, { name: "Waiting", category: "waiting" }, { name: "Done", category: "done" }, { name: "Dropped", category: "dropped" },
  ],
  kanban: [
    { name: "To do", category: "todo" }, { name: "In progress", category: "doing", wip: 3 }, { name: "Blocked", category: "waiting" },
    { name: "Waiting", category: "waiting" }, { name: "Done", category: "done" }, { name: "Dropped", category: "dropped" },
  ],
  scrumban: [
    { name: "Backlog", category: "todo" }, { name: "Ready", category: "todo", wip: 5 }, { name: "In progress", category: "doing", wip: 3 },
    { name: "Review", category: "doing", wip: 2 }, { name: "Blocked", category: "waiting" }, { name: "Done", category: "done" }, { name: "Dropped", category: "dropped" },
  ],
  waterfall: [
    { name: "Not started", category: "todo" }, { name: "In progress", category: "doing" }, { name: "Blocked", category: "waiting" },
    { name: "Waiting", category: "waiting" }, { name: "Done", category: "done" }, { name: "Dropped", category: "dropped" },
  ],
  shapeup: [
    { name: "To do", category: "todo" }, { name: "Building", category: "doing" }, { name: "Blocked", category: "waiting" },
    { name: "Done", category: "done" }, { name: "Cut", category: "dropped" },
  ],
  custom: [
    { name: "To do", category: "todo" }, { name: "In progress", category: "doing" }, { name: "Blocked", category: "waiting" },
    { name: "Waiting", category: "waiting" }, { name: "Done", category: "done" }, { name: "Dropped", category: "dropped" },
  ],
};

export const METHODOLOGY_LABEL: Record<Methodology, string> = {
  scrum: "Scrum", kanban: "Kanban", scrumban: "Scrumban", waterfall: "Waterfall (phased)", shapeup: "Shape Up", custom: "Custom",
};

export const METHODOLOGY_HELP: Record<Methodology, string> = {
  scrum: "Time-boxed sprints with a goal and capacity, a ranked backlog, story points and velocity.",
  kanban: "Continuous flow on a board with WIP limits per column; measures cycle time and throughput.",
  scrumban: "A Kanban board with WIP limits plus light planning cadences; sprints optional.",
  waterfall: "Phases with entry and exit gates, milestones and deliverables on a timeline.",
  shapeup: "Fixed-length cycles with a bet list. Shape the work, bet on it, track it on the hill; unfinished bets do not roll over.",
  custom: "Your own statuses and tabs.",
};

export type ProjectTab =
  | "overview" | "board" | "backlog" | "sprints" | "cycles" | "okrs" | "timeline" | "tasks" | "matrix" | "deliverables"
  | "commitments" | "raid" | "decisions" | "updates" | "notes" | "people" | "metrics" | "settings";

export const TAB_LABEL: Record<ProjectTab, string> = {
  overview: "Overview", board: "Board", backlog: "Backlog", sprints: "Sprints", cycles: "Cycles", okrs: "OKRs", timeline: "Timeline", tasks: "Tasks", matrix: "Matrix",
  deliverables: "Deliverables", commitments: "Commitments", raid: "RAID", decisions: "Decisions", updates: "Updates",
  notes: "Notes", people: "People", metrics: "Metrics", settings: "Settings",
};

export function tabsFor(methodology: Methodology, kind: "project" | "personal"): ProjectTab[] {
  if (kind === "personal") return ["overview", "board", "tasks", "matrix", "commitments", "notes", "settings"];
  const common: ProjectTab[] = ["tasks", "matrix", "okrs", "deliverables", "commitments", "raid", "decisions", "updates", "notes", "people", "metrics", "settings"];
  switch (methodology) {
    case "scrum": return ["overview", "board", "backlog", "sprints", "timeline", ...common];
    case "scrumban": return ["overview", "board", "backlog", "sprints", "timeline", ...common];
    case "kanban": return ["overview", "board", "timeline", ...common];
    case "waterfall": return ["overview", "timeline", "board", ...common];
    case "shapeup": return ["overview", "cycles", "board", "timeline", ...common];
    default: return ["overview", "board", "backlog", "timeline", ...common];
  }
}

export function vocabulary(methodology: Methodology): { item: string; items: string; estimate: "points" | "hours" } {
  switch (methodology) {
    case "scrum":
    case "scrumban":
      return { item: "story", items: "stories", estimate: "points" };
    case "waterfall":
      return { item: "work package", items: "work packages", estimate: "hours" };
    case "shapeup":
      return { item: "scope task", items: "scope tasks", estimate: "hours" };
    default:
      return { item: "card", items: "cards", estimate: "hours" };
  }
}

export const ITEM_TYPES = ["epic", "story", "task", "bug", "spike", "subtask"] as const;
export const ITEM_TYPE_LABEL: Record<(typeof ITEM_TYPES)[number], string> = {
  epic: "Epic", story: "Story", task: "Task", bug: "Bug", spike: "Spike", subtask: "Sub-task",
};
