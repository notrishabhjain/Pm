import { ENTITY_TABLE, type Op } from "../types";

/**
 * The tables a change of ours can touch, so only those are read again. A task
 * change can also move its phone link and the promise it carries, and bring in a person. Anything
 * else the database does on the side is announced by realtime.
 */
export function tablesTouched(ops: Pick<Op, "entity">[]): Set<string> {
  const out = new Set<string>();
  for (const { entity } of ops) {
    out.add(ENTITY_TABLE[entity]);
    if (entity === "task") { out.add("pm_tm_link"); out.add("pm_commitment"); out.add("pm_person"); }
    if (entity === "space") { out.add("pm_workflow_status"); out.add("pm_task"); }
    if (entity === "deliverable" || entity === "commitment") out.add("pm_task");
  }
  return out;
}

interface Deps {
  /** Reads these tables; returns the part of the data they hold. */
  read: (tables: string[]) => Promise<Record<string, unknown>>;
  merge: (part: Record<string, unknown>) => void;
  /** Reads everything: when a partial read fails. */
  all: () => void;
  /** True while something else is reading everything. */
  busy: () => boolean;
}

/**
 * Collects the tables that changed and reads them together, a moment later.
 * A read that a write of ours overtook is thrown away and done again, so an
 * old answer never replaces what was just typed.
 */
export class Refresher {
  private dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private since = 0;
  private running = false;
  private writes = 0;
  private seq = 0;
  constructor(private deps: Deps, private wait = 400, private longest = 2000) {}

  mark(tables: Iterable<string>) {
    for (const t of tables) this.dirty.add(t);
    if (!this.since) this.since = Date.now();
    if (this.timer) clearTimeout(this.timer);
    // wait for a burst to end, but not for ever: a phone sync can be hundreds of rows
    this.timer = setTimeout(() => void this.flush(), Math.max(0, Math.min(this.wait, this.since + this.longest - Date.now())));
  }
  writeStarted() { this.writes++; this.seq++; }
  writeEnded() { this.writes--; this.seq++; }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.since = 0; }

  private async flush() {
    this.timer = null;
    this.since = 0;
    if (!this.dirty.size) return;
    if (this.running || this.writes > 0 || this.deps.busy()) return this.mark([]);
    const tables = [...this.dirty];
    this.dirty.clear();
    this.running = true;
    const seq = this.seq;
    try {
      const part = await this.deps.read(tables);
      if (seq === this.seq && !this.deps.busy()) this.deps.merge(part);
      else this.mark(tables);
    } catch {
      this.deps.all();
    } finally {
      this.running = false;
    }
  }
}
