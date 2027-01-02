"use client";

import { fmtStamp } from "@/lib/dates";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { usePhoneSync, useSyncNow } from "@/lib/data/phoneSync";
import { ago, syncSummary } from "@/lib/syncText";
import { MAPPING_TABLE } from "@/lib/sync/mapping";
import { type SyncLogRow, type TmMapping } from "@/lib/types";
import { Badge, Button, Card, cx, Empty, Select } from "@/components/ui";

export function SyncTab() {
  const { data, reload, toast } = useStore();
  const [maps, setMaps] = useState<TmMapping[]>([]);
  const [log, setLog] = useState<SyncLogRow[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [m, l] = await Promise.all([
      supabase.from("pm_tm_mapping").select("*").order("kind").order("tm_value"),
      supabase.from("pm_sync_log").select("*").order("at", { ascending: false }).limit(100),
    ]);
    setMaps((m.data ?? []) as TmMapping[]);
    setLog((l.data ?? []) as SyncLogRow[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const phone = usePhoneSync();
  const syncNow = useSyncNow();
  const paused = data.profile?.tm_sync_paused ?? false;
  const linked = data.tmLinks.filter((l) => l.state === "linked").length;
  const pending = data.tmLinks.filter((l) => l.state === "pending").length;
  const conflicts = log.filter((l) => l.outcome === "conflict" && !l.seen);
  const rpc = async (fn: string, args: Record<string, unknown> = {}, ok?: string) => {
    setBusy(true);
    const { data: r, error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) toast({ text: errorText(error), tone: "error" });
    else if (ok) toast({ text: `${ok}${r && typeof r === "object" ? `: ${JSON.stringify(r)}` : ""}`, tone: "ok" });
    await Promise.all([load(), reload()]);
  };
  return (
    <div className="space-y-4">
      <Card title="Sync now" actions={<span className="text-sm muted">Last phone sync: {ago(phone.data?.last_phone_sync ?? null)}</span>}>
        <p className="mb-3 text-base">
          Changes made here reach the phone within seconds and changes on the phone reach PM the same way. If something looks out of step, press this: it compares every linked task, keeps the later edit, and queues anything new for the phone.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button tone="primary" disabled={syncNow.isPending || paused}
            onClick={() => syncNow.mutate(undefined, {
              onSuccess: (r) => { toast({ text: syncSummary(r), tone: "ok" }); void load(); },
              onError: (e) => toast({ text: errorText(e), tone: "error" }),
            })}>{syncNow.isPending ? "Syncing…" : "Sync now"}</Button>
          {paused ? <span className="text-sm muted">Sync is paused. Resume it below first.</span> : null}
          {phone.data?.waiting ? <span className="text-sm muted">{phone.data.waiting} waiting for the phone to pick up.</span> : null}
        </div>
        <p className="mt-3 text-sm muted">
          The phone checks on its own every few minutes (you choose how often in TaskMind, under Settings → Web access) and instantly when something changes. It works on mobile data as well as Wi-Fi.
        </p>
      </Card>
      <Card title="Status" actions={<Badge className={paused ? "bg-warn-soft text-warn" : "bg-ok-soft text-ok"}>{paused ? "paused" : "on"}</Badge>}>
        <p className="mb-3 text-base">{linked} tasks linked · {pending} waiting for the phone to pick them up · {conflicts.length} unseen conflict{conflicts.length === 1 ? "" : "s"}.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => rpc("pm_tm_set_paused", { p_paused: !paused }, paused ? "Resumed and caught up" : "Paused")}>{paused ? "Resume sync" : "Pause sync"}</Button>
          <Button disabled={busy} onClick={() => rpc("pm_tm_backfill", {}, "Imported from TaskMind")}>Bring in all TaskMind tasks</Button>
        </div>
        <p className="mt-3 text-sm muted">
          Status, title, notes, due date, reminder, priority and tags flow both ways. Tasks made on the phone arrive here; tasks made here reach the phone within seconds.
          The phone needs the TaskMind update that keeps the web id of new tasks (schema v7, <code>web_origin_id</code>) to link them without a title match.
        </p>
      </Card>
      <Card title="Where TaskMind tasks go" actions={<span className="text-sm muted">Matters and areas from the phone</span>}>
        {maps.length ? (
          <div className="overflow-x-auto"><table className="sheet-table text-base">
            <thead><tr className="text-left text-sm muted"><th className="py-1">On the phone</th><th>Goes to</th><th>Ignore</th></tr></thead>
            <tbody>
              {maps.map((m) => (
                <tr key={m.id} className="border-t line">
                  <td className="py-2"><Badge>{m.kind}</Badge> {m.tm_label ?? m.tm_value}</td>
                  <td>
                    <Select aria-label="Space" className="py-1 text-sm" value={m.space_id ?? ""} onChange={(e) => rpc("pm_tm_set_mapping", { p_kind: m.kind, p_value: m.tm_value, p_space: e.target.value || null, p_ignored: m.ignored }, "Mapping saved")}>
                      <option value="">No project or area</option>
                      {data.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </Select>
                  </td>
                  <td><label className="grid size-11 place-items-center"><input type="checkbox" aria-label="Ignore" checked={m.ignored} onChange={(e) => rpc("pm_tm_set_mapping", { p_kind: m.kind, p_value: m.tm_value, p_space: m.space_id, p_ignored: e.target.checked }, "Mapping saved")} /></label></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <Empty>No matters or areas seen yet. They appear when TaskMind tasks arrive.</Empty>}
      </Card>
      <Card title="Field mapping">
        <div className="overflow-x-auto"><table className="sheet-table text-base">
          <thead><tr className="text-left text-sm muted"><th className="py-1">Here</th><th>To TaskMind</th><th>Back</th></tr></thead>
          <tbody>{MAPPING_TABLE.map((r) => <tr key={r.here} className="border-t line"><td className="py-1">{r.here}</td><td>{r.out}</td><td>{r.back}</td></tr>)}</tbody>
        </table></div>
      </Card>
      <Card title="Sync log" actions={conflicts.length ? <Button size="sm" onClick={async () => { await supabase.from("pm_sync_log").update({ seen: true }).eq("seen", false); void load(); }}>Mark all seen</Button> : null}>
        {log.length ? (
          <ul className="divide-y line text-base">
            {log.map((l) => (
              <li key={l.id} className={cx("flex flex-wrap gap-2 py-2", l.outcome === "conflict" && !l.seen && "bg-warn-soft")}>
                <span className="w-36 text-sm muted">{fmtStamp(l.at)}</span>
                <Badge>{l.direction === "in" ? "From phone" : "To phone"}</Badge>
                <span className="font-semibold">{l.outcome}</span>
                <span className="min-w-0 flex-1 break-words text-sm muted">{l.detail}{l.lost_value ? ` · lost: ${JSON.stringify(l.lost_value)}` : ""}</span>
                {l.pm_task_id && data.tasks.some((t) => t.id === l.pm_task_id) ? (
                  <span className="flex gap-1">
                    <button type="button" className="text-sm text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" onClick={() => rpc("pm_tm_resync", { p_task: l.pm_task_id }, "Sent again")}>Resend</button>
                    <button type="button" className="text-sm muted min-h-11 underline-offset-4" onClick={() => rpc("pm_tm_unlink", { p_task: l.pm_task_id }, "Unlinked")}>Unlink</button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing has synced yet.</Empty>}
      </Card>
    </div>
  );
}
