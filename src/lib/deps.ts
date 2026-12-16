import type { Link } from "./types";

/**
 * Dependencies (FR-TSK-7). A "blocks" link from A to B means A blocks B: B
 * cannot sensibly finish before A. Works for tasks and deliverables alike.
 */
type L = Pick<Link, "from_id" | "to_id" | "kind" | "deleted_at">;

const live = (links: L[]) => links.filter((l) => l.kind === "blocks" && !l.deleted_at);

/** Open items that block `id`. */
export function blockersOf(id: string, links: L[], isOpen: (id: string) => boolean): string[] {
  return live(links).filter((l) => l.to_id === id && isOpen(l.from_id)).map((l) => l.from_id);
}

/** Items that `id` blocks. */
export function blockedBy(id: string, links: L[]): string[] {
  return live(links).filter((l) => l.from_id === id).map((l) => l.to_id);
}

/**
 * After `doneId` is finished: the items it blocked that now have no open
 * blocker left. `isOpen` should already treat `doneId` as finished.
 */
export function newlyUnblocked(doneId: string, links: L[], isOpen: (id: string) => boolean): string[] {
  return blockedBy(doneId, links).filter((b) => isOpen(b) && blockersOf(b, links, isOpen).length === 0);
}

/** Whether adding "from blocks to" would close a circle. The server refuses these too. */
export function wouldCycle(from: string, to: string, links: L[]): boolean {
  if (from === to) return true;
  const next = new Map<string, string[]>();
  for (const l of live(links)) next.set(l.from_id, [...(next.get(l.from_id) ?? []), l.to_id]);
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(next.get(cur) ?? []));
  }
  return false;
}
