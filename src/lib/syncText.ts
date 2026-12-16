/** What PM knows about the phone link: is it on, how much is waiting, when the phone last checked in. */
export type PhoneSyncStatus = {
  connected: boolean;
  paused: boolean;
  waiting: number;
  last_phone_sync: string | null;
};

export type PhoneSyncResult = PhoneSyncStatus & { sent?: number; received?: number; queued?: number };

/** One plain sentence for a sync result. */
export function syncSummary(r: PhoneSyncResult): string {
  const sent = r.sent ?? 0, got = r.received ?? 0, queued = r.queued ?? 0;
  const parts: string[] = [];
  if (got) parts.push(`${got} update${got === 1 ? "" : "s"} from the phone`);
  if (sent) parts.push(`${sent} sent to the phone`);
  if (queued) parts.push(`${queued} new task${queued === 1 ? "" : "s"} queued for the phone`);
  const base = parts.length ? `Synced: ${parts.join(", ")}.` : "Everything on this side is in sync.";
  return r.waiting ? `${base} ${r.waiting} waiting for the phone to pick up.` : base;
}

/** "3 min ago" style age of the phone's last check-in. */
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "never";
  const m = Math.max(0, Math.round((now - t) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
