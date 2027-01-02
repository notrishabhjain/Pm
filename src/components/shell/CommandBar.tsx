"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { useUi } from "./ui-state";
import { cx, Icon, type IconName } from "../ui";

interface Hit { entity: string; id: string; title: string; snippet: string | null; space_id: string | null }
interface Row { key: string; icon?: IconName; label: string; hint?: string; run: () => void }

const PAGES: [string, string][] = [
  ["Tasks", "/"], ["Confirm", "/inbox"], ["Waiting", "/waiting"], ["More", "/more"], ["Skipped and dropped", "/discarded"], ["Portfolio", "/portfolio"], ["All tasks", "/tasks"], ["Commitments", "/commitments"],
  ["Deliverables", "/deliverables"], ["People", "/people"], ["Calendar", "/calendar"], ["Notes", "/notes"], ["Weekly review", "/review"],
  ["Week plan", "/plan"], ["Routines", "/routines"], ["Meeting prep", "/prep"], ["OKRs", "/okrs"], ["API and webhooks", "/settings?tab=integrations"],
  ["Reports", "/reports"], ["Settings", "/settings"],
];

/** Ctrl/Cmd-K (FR-SRC-1, FR-AI-10): jump anywhere, search everything, or ask AI to do it. */
export function CommandBar() {
  const router = useRouter();
  const { commandOpen, setCommandOpen, openTask, openAi, openQuickAdd } = useUi();
  const { data } = useStore();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandOpen) { setQ(""); setHits([]); setSel(0); setTimeout(() => inputRef.current?.focus(), 0); }
  }, [commandOpen]);

  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setHits([]); return; }
    const timer = setTimeout(async () => {
      const { data: rows } = await supabase.rpc("pm_search", { p_q: s, p_limit: 20 });
      setHits((rows ?? []) as Hit[]);
    }, 180);
    return () => clearTimeout(timer);
  }, [q]);

  const close = () => setCommandOpen(false);
  const go = (href: string) => { close(); router.push(href); };

  const rows: Row[] = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out: Row[] = [];
    if (s) {
      out.push({ key: "ai", icon: "sparkles", label: `Ask AI: “${q.trim()}”`, hint: "Find, change or plan in plain words", run: () => { close(); openAi({ action: "command", input: q.trim() }); } });
      out.push({ key: "new", icon: "plus", label: `New task: “${q.trim()}”`, run: () => { close(); openQuickAdd(); } });
    }
    PAGES.filter(([n]) => !s || n.toLowerCase().includes(s)).forEach(([n, href]) => out.push({ key: `p${href}`, label: n, hint: "Go to", run: () => go(href) }));
    data.spaces.filter((sp) => !sp.archived_at && (!s || sp.name.toLowerCase().includes(s))).slice(0, 8)
      .forEach((sp) => out.push({ key: `s${sp.id}`, label: sp.name, hint: sp.kind === "project" ? "Project" : "Area", run: () => go(`/s/${sp.id}`) }));
    hits.forEach((h) => out.push({
      key: `h${h.entity}${h.id}`, label: h.title, hint: h.entity,
      run: () => {
        if (h.entity === "task") { close(); openTask(h.id); }
        else if (h.entity === "person") go(`/people/${h.id}`);
        else if (h.entity === "note") go(`/notes?id=${h.id}`);
        else if (h.entity === "commitment") go(`/commitments?id=${h.id}`);
        else if (h.entity === "deliverable") go(`/deliverables?id=${h.id}`);
        else if (h.space_id) go(`/s/${h.space_id}`);
      },
    }));
    return out;
  }, [q, hits, data.spaces]);

  if (!commandOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-backdrop p-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label="Command bar" className="panel w-full max-w-xl overflow-hidden shadow-float">
        <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} aria-label="Search or ask"
          placeholder="Search, jump, or tell AI what to do…" className="min-h-14 w-full border-b line bg-transparent px-5 py-3 text-lg outline-none"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((x) => Math.min(rows.length - 1, x + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel((x) => Math.max(0, x - 1)); }
            if (e.key === "Enter") { e.preventDefault(); rows[sel]?.run(); }
          }} />
        <ul role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {rows.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === sel}>
              <button type="button" onMouseEnter={() => setSel(i)} onClick={r.run}
                className={cx("flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-base", i === sel && "bg-brand-soft")}>
                <span className="min-w-0 break-words">{r.icon ? <><Icon name={r.icon} /> </> : null}{r.label}</span>
                {r.hint ? <span className="shrink-0 text-sm muted">{r.hint}</span> : null}
              </button>
            </li>
          ))}
        </ul>
        <div className="px-5 pb-4 pt-1 text-sm muted max-sm:hidden">Arrows to move · Enter to open · Esc to close</div>
      </div>
    </div>
  );
}
