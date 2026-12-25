import type { Task } from "./types";

/** The first useful line of a task's notes, without list marks or headings, cut to a readable length. */
export function firstLine(text: string | null | undefined, max = 120): string | null {
  for (const raw of (text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:(?:[-*•>]+|\d+[.)]|#{1,6})\s*)?(?:\[[ xX]\]\s*)?/, "").trim();
    if (line) return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
  }
  return null;
}

/**
 * The one line under a task's title, the same on every screen: who it waits on
 * or was promised to, else what its description says, else the words it came from. Nothing when
 * there is nothing to say, so a bare task stays a bare line.
 */
export function detailLine(t: Pick<Task, "notes" | "evidence" | "waiting_reason" | "waiting_person_id"> & { reason_line?: string | null; tags?: string[] }, personName: string | null, fromName: string | null = null): string | null {
  if (t.reason_line) return t.reason_line;
  if (t.waiting_person_id) return `Waiting on ${personName || "someone"}${t.waiting_reason ? `: ${t.waiting_reason}` : ""}`;
  if (t.tags?.includes("promised")) return `You promised ${fromName || "this"}`;
  const notes = firstLine(t.notes);
  if (notes) return notes;
  const quote = firstLine(t.evidence, 100);
  return quote ? `“${quote}”` : null;
}

/** A status worth saying out loud. To do and done are shown by the checkbox, so they say nothing. */
export function statusNote(t: Pick<Task, "category" | "status_id">, statusName: string | undefined): string | null {
  if (t.category === "doing") return statusName && !/^to ?do$/i.test(statusName) ? statusName : "In progress";
  if (t.category === "waiting") return "Waiting";
  return null;
}
