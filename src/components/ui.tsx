"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import type { Category, Health, Priority, WorkKind } from "@/lib/types";
import { CATEGORY_LABEL, KIND_LABEL } from "@/lib/types";

/** Small, dependency-free UI kit. Every control has a visible focus ring (globals.css) and a label. */

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(" ");
}

type BtnTone = "primary" | "default" | "ghost" | "danger";
const TONE: Record<BtnTone, string> = {
  primary: "bg-brand-600 text-white hover:bg-brand-700 border-transparent shadow-sm",
  default: "bg-[var(--panel)] hover:bg-black/5 dark:hover:bg-white/5 line border",
  ghost: "border-transparent hover:bg-black/5 dark:hover:bg-white/10",
  danger: "bg-red-600 text-white hover:bg-red-700 border-transparent",
};

export function Button({ tone = "default", size = "md", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: BtnTone; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition disabled:opacity-50 disabled:cursor-not-allowed",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm",
        TONE[tone],
        className,
      )}
    />
  );
}

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(/(^|\s)w-/.test(className ?? "") ? null : "w-full", "rounded-lg border line bg-[var(--panel)] px-3 py-2 text-sm outline-none focus:border-brand-500", className)} />;
}

export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cx("w-full rounded-lg border line bg-[var(--panel)] px-2.5 py-1.5 text-sm outline-none focus:border-brand-500", className)} />;
}

export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...p} className={cx("rounded-lg border line bg-[var(--panel)] px-2 py-1.5 text-sm outline-none focus:border-brand-500", className)}>
      {children}
    </select>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block text-sm", className)}>
      <span className="mb-1 block text-xs font-medium muted">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs muted">{hint}</span> : null}
    </label>
  );
}

export function Check({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("panel p-4 md:p-5", className)}>
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title ? <h2 className="text-[15px] font-semibold">{title}</h2> : <span />}
          {actions ? <div className="flex items-center gap-1.5">{actions}</div> : null}
        </div>
      )}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed line px-4 py-8 text-center text-sm muted">{children}</p>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm muted">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      {label}
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub ? <p className="mt-0.5 text-sm muted">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

const PRI_CLS: Record<Priority, string> = {
  P0: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
  P1: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
  P2: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  P3: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};
export function PriorityBadge({ p, labels }: { p: Priority; labels?: Record<Priority, string> }) {
  return <span title={labels?.[p]} className={cx("rounded px-1.5 py-0.5 text-[11px] font-semibold", PRI_CLS[p])}>{p}</span>;
}

const CAT_CLS: Record<Category, string> = {
  todo: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  doing: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
  waiting: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  done: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  dropped: "bg-zinc-100 text-zinc-500 line-through dark:bg-zinc-800",
};
export function CategoryBadge({ c, label }: { c: Category; label?: string }) {
  return <span className={cx("rounded px-1.5 py-0.5 text-[11px] font-medium", CAT_CLS[c])}>{label ?? CATEGORY_LABEL[c]}</span>;
}

export function Badge({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cx("rounded bg-black/5 px-1.5 py-0.5 text-[11px] font-medium dark:bg-white/10", className)}>{children}</span>;
}

const HEALTH_CLS: Record<Health, string> = { green: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500" };
export function HealthDot({ h, title }: { h: Health; title?: string }) {
  // shape as well as colour (NFR-ACC-3): text label for screen readers
  return (
    <span className="inline-flex items-center gap-1" title={title ?? h}>
      <span className={cx("inline-block h-2.5 w-2.5 rounded-full", HEALTH_CLS[h])} aria-hidden />
      <span className="sr-only">{h}</span>
    </span>
  );
}

export function Modal({ open, onClose, title, children, wide, footer }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey);
    setTimeout(() => {
      const box = ref.current;
      if (!box || box.contains(document.activeElement)) return; // an autoFocus field already has it
      (box.querySelector<HTMLElement>("input:not([type=checkbox]),textarea,select") ?? box.querySelector<HTMLElement>("button"))?.focus();
    }, 0);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[8vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}
        className={cx("panel flex max-h-[84vh] w-full flex-col shadow-xl", wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-center justify-between border-b line px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" aria-label="Close" className="rounded p-1 muted hover:bg-black/5" onClick={onClose}>✕</button>
        </div>
        <div className="overflow-y-auto px-4 py-3">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t line px-4 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" className="flex h-full w-full max-w-xl flex-col bg-[var(--panel)] shadow-2xl">
        <div className="flex items-center justify-between border-b line px-4 py-3">
          <div className="min-w-0 flex-1 text-sm font-semibold">{title}</div>
          <button type="button" aria-label="Close" className="rounded p-1 muted hover:bg-black/5" onClick={onClose}>✕</button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3">{children}</div>
      </aside>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void; label?: string }) {
  return (
    <div role="tablist" aria-label={label} className="mb-4 flex max-w-full gap-1 overflow-x-auto border-b line [scrollbar-width:none]">
      {tabs.map((t) => (
        <button key={t.id} role="tab" type="button" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx("whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm", value === t.id ? "border-brand-600 font-medium" : "border-transparent muted hover:text-[var(--ink)]")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A small popover menu (used for "Move to", row actions). Keyboard: Enter/Space opens, Esc closes, arrows move. */
export function Menu({ label, items, buttonClass, align = "right" }: {
  label: ReactNode; items: ({ label: ReactNode; onClick: () => void; danger?: boolean } | "sep")[]; buttonClass?: string; align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", off);
    setTimeout(() => ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus(), 0);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setOpen(false); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    els[(i + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length]?.focus();
  };
  return (
    <div className="relative inline-block" ref={ref} onKeyDown={onKey}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} className={cx("rounded px-1.5 py-0.5 text-sm hover:bg-black/5 dark:hover:bg-white/10", buttonClass)}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        {label}
      </button>
      {open && (
        <div role="menu" className={cx("absolute z-30 mt-1 max-h-80 min-w-48 overflow-y-auto rounded-lg border line bg-[var(--panel)] py-1 shadow-lg", align === "right" ? "right-0" : "left-0")}>
          {items.map((it, i) =>
            it === "sep" ? <div key={i} className="my-1 hairline" /> : (
              <button key={i} role="menuitem" type="button"
                className={cx("block w-full px-3 py-1.5 text-left text-sm hover:bg-black/5 focus:bg-black/5 dark:hover:bg-white/10", it.danger && "text-red-600")}
                onClick={(e) => { e.stopPropagation(); setOpen(false); it.onClick(); }}>
                {it.label}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/** Inline-editable text: click to edit, Enter saves, Esc cancels. */
export function InlineText({ value, onSave, className, placeholder, ariaLabel }: { value: string; onSave: (v: string) => void; className?: string; placeholder?: string; ariaLabel?: string }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  if (!editing) {
    return (
      <button type="button" aria-label={ariaLabel ?? "Edit"} className={cx("w-full truncate rounded px-1 text-left hover:bg-black/5", className)} onClick={() => setEditing(true)}>
        {value || <span className="muted">{placeholder ?? "Add…"}</span>}
      </button>
    );
  }
  return (
    <Input autoFocus value={v} aria-label={ariaLabel} onChange={(e) => setV(e.target.value)}
      onBlur={() => { setEditing(false); if (v.trim() !== value) onSave(v.trim()); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") { setV(value); setEditing(false); }
      }} />
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: "red" | "amber" | "green" }) {
  return (
    <div className="panel px-3 py-2">
      <div className="text-xs muted">{label}</div>
      <div className={cx("text-lg font-semibold", tone === "red" && "text-red-600", tone === "amber" && "text-amber-600", tone === "green" && "text-emerald-600")}>{value}</div>
    </div>
  );
}

export function download(name: string, content: string | Blob, type = "text/plain") {
  const blob = typeof content === "string" ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


const KIND_CLS: Record<Exclude<WorkKind, "task">, string> = {
  commitment: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
  deliverable: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200",
  followup: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
};
export const KIND_ICON: Record<WorkKind, string> = { task: "☑", commitment: "🤝", deliverable: "📦", followup: "↩" };
/**
 * What a task is. Commitments, deliverables and follow-ups get a coloured pill; a plain task is
 * a quiet word, shown on rows so every task visibly has a type. `by` says who decided: the words
 * (auto), the AI, or you.
 */
export function KindBadge({ k, by, plain }: { k: WorkKind; by?: "auto" | "ai" | "user"; plain?: boolean }) {
  const how = by === "ai" ? " (set by AI)" : by === "user" ? " (set by you)" : by === "auto" ? " (worked out from the words)" : "";
  if (k === "task") return plain ? <span title={`Task${how}`} className="whitespace-nowrap">☑ Task</span> : null;
  return (
    <span title={`${KIND_LABEL[k]}${how}`}
      className={cx("inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium", KIND_CLS[k])}>
      <span aria-hidden>{KIND_ICON[k]}</span><span>{KIND_LABEL[k]}</span>{by === "ai" ? <span aria-hidden title="Set by AI">✨</span> : null}
    </span>
  );
}

/** A pill the user can switch on; used for quick filters. */
export function Chip({ active, onClick, children, count }: { active?: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button type="button" aria-pressed={!!active} onClick={onClick}
      className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-sm transition-colors",
        active ? "border-brand-600 bg-brand-600 font-medium text-white" : "line bg-[var(--panel)] hover:bg-black/5 dark:hover:bg-white/5")}>
      {children}
      {count != null ? <span className={cx("rounded-full px-1.5 text-[11px]", active ? "bg-white/25" : "bg-black/5 dark:bg-white/10")}>{count}</span> : null}
    </button>
  );
}

/** Hides the secondary stuff until it is wanted. */
export function Collapsible({ title, children, defaultOpen = false, count }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; count?: number }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="panel">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 px-4 py-3 text-left md:px-5">
        <span aria-hidden className="w-3 text-xs muted">{open ? "▾" : "▸"}</span>
        <span className="text-[15px] font-semibold">{title}</span>
        {count ? <span className="rounded-full bg-black/5 px-1.5 text-[11px] dark:bg-white/10">{count}</span> : null}
      </button>
      {open ? <div className="border-t line px-4 py-3 md:px-5">{children}</div> : null}
    </section>
  );
}
