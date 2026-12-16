"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { findUrls } from "@shared/links";
import type { LinkPreview } from "@/lib/types";
import { cx } from "./ui";

const ICON: Record<LinkPreview["provider"], string> = { github: "GH", linear: "LN", jira: "JR", gdocs: "G", web: "↗" };
const STATE_TONE = (s?: string) => {
  const v = (s ?? "").toLowerCase();
  if (["merged", "done", "closed", "resolved", "completed", "shipped"].includes(v)) return "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300";
  if (["open", "in progress", "in review", "todo", "to do", "draft", "started"].includes(v)) return "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300";
  return "bg-black/5 dark:bg-white/10";
};

// One answer per link per page load; the function caches for six hours on top.
const memo = new Map<string, LinkPreview>();

/**
 * FR-INT-1: title and status for Jira, Linear, GitHub and Google Docs links
 * found in some text. Read-only. A link that cannot be read, or when the
 * link-preview function is not deployed, shows as the plain link.
 */
export function LinkPreviews({ text, className }: { text: string | null | undefined; className?: string }) {
  const urls = findUrls(text ?? "");
  const key = urls.join(" ");
  const [, setTick] = useState(0);

  useEffect(() => {
    const missing = key ? key.split(" ").filter((u) => !memo.has(u)) : [];
    if (!missing.length) return;
    let live = true;
    supabase.functions.invoke("link-preview", { body: { urls: missing } }).then(({ data, error }) => {
      const got: LinkPreview[] = error ? [] : ((data as { previews?: LinkPreview[] })?.previews ?? []);
      for (const u of missing) memo.set(u, got.find((p) => p.url === u) ?? { url: u, provider: "web", ok: false });
      if (live) setTick((n) => n + 1);
    }).catch(() => {
      for (const u of missing) memo.set(u, { url: u, provider: "web", ok: false });
      if (live) setTick((n) => n + 1);
    });
    return () => { live = false; };
  }, [key]);

  if (!urls.length) return null;
  return (
    <ul className={cx("space-y-1", className)} aria-label="Links">
      {urls.map((u) => {
        const p = memo.get(u);
        return (
          <li key={u} className="flex min-w-0 items-center gap-2 text-sm">
            <span aria-hidden className="w-6 shrink-0 rounded bg-black/5 text-center text-[10px] font-semibold leading-5 dark:bg-white/10">{ICON[p?.provider ?? "web"]}</span>
            <a href={u} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate hover:underline" title={p?.error ?? u}>
              {p?.ok && p.title ? p.title : u}
            </a>
            {p?.ok && p.state ? <span className={cx("shrink-0 rounded px-1.5 text-[11px]", STATE_TONE(p.state))}>{p.state}</span> : null}
            {p?.ok && p.detail ? <span className="hidden shrink-0 text-xs muted sm:inline">{p.detail}</span> : null}
            {!p ? <span className="shrink-0 text-xs muted">…</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
