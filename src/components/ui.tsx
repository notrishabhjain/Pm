"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import type { Health, Priority, WorkKind } from "@/lib/types";
import { KIND_LABEL } from "@/lib/types";
import { hueClass } from "@/lib/hues";
import { Icon, type IconName } from "./Icon";

export { Icon, type IconName };

/** Small, dependency-free UI kit in the RJ design system. Every control is 44px or more under a finger, has a visible focus ring (globals.css) and a label. */

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(" ");
}

type BtnTone = "primary" | "default" | "ghost" | "danger";
const TONE: Record<BtnTone, string> = {
  primary: "bg-brand text-brand-ink hover:bg-brand-hover",
  default: "btn-plain bg-surface-2 text-ink hover:bg-edge",
  ghost: "text-brand hover:bg-surface-2",
  danger: "bg-bad text-bad-ink hover:opacity-90",
};
/** The look of a button, for links that act like one. */
export function btn(tone: BtnTone = "default", size: "sm" | "md" = "md"): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-full text-center font-semibold leading-tight transition disabled:cursor-default disabled:opacity-50 focus-visible:rounded-full [&_svg]:size-[18px]",
    size === "sm" ? "min-h-11 px-4 text-sm" : "min-h-12 px-5 text-base",
    TONE[tone],
  );
}

export function Button({ tone = "default", size = "md", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: BtnTone; size?: "sm" | "md" }) {
  return <button type="button" {...p} className={cx(btn(tone, size), className)} />;
}

/** A round button that is only an icon: always with a label for screen readers. */
export function IconButton({ icon, label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...p}
      className={cx("inline-grid size-11 shrink-0 place-items-center rounded-full text-soft hover:bg-surface-2 hover:text-ink focus-visible:rounded-full", className)}>
      <Icon name={icon} />
    </button>
  );
}

const FIELD = "min-h-12 rounded-md border border-field bg-surface px-4 py-2 text-base text-ink disabled:bg-surface-2 disabled:text-soft";

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(/(^|\s)w-/.test(className ?? "") ? null : "w-full", FIELD, className)} />;
}

export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cx("w-full", FIELD, className)} />;
}

export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx("max-w-full", FIELD, className)}>{children}</select>;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block text-base", className)}>
      <span className="mb-2 block text-sm font-semibold">{label}</span>
      {children}
      {hint ? <span className="mt-2 block text-sm muted">{hint}</span> : null}
    </label>
  );
}

export function Check({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-base">
      <input type="checkbox" className="size-5 shrink-0 accent-brand" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** The tick at the front of a row: a small box in a full-size hit area. */
export function RowCheck({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="-my-2 -ml-2 grid size-11 shrink-0 cursor-pointer place-items-center">
      <input type="checkbox" aria-label={label} className="size-[22px] accent-brand" checked={checked} onChange={onChange} />
    </label>
  );
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("panel p-5 md:p-6", className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {title ? <h2 className="text-lg font-bold tracking-tight">{title}</h2> : <span />}
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      )}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-base text-balance muted">{children}</p>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-base muted">
      <span aria-hidden className="size-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
      {label}
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {sub ? <p className="mt-1 text-base muted">{sub}</p> : null}
      </div>
      {actions ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

const PRI_CLS: Record<Priority, string> = {
  P0: "bg-bad-soft text-bad",
  P1: "bg-warn-soft text-warn",
  P2: "bg-surface-2 text-ink",
  P3: "bg-surface-2 text-soft",
};
const PILL = "inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold leading-tight";
export function PriorityBadge({ p, labels }: { p: Priority; labels?: Record<Priority, string> }) {
  return <span title={labels?.[p]} className={cx(PILL, "tabular-nums", PRI_CLS[p])}>{p}</span>;
}

export function Badge({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cx(PILL, /(^|\s)bg-/.test(className ?? "") ? null : "bg-surface-2", className)}>{children}</span>;
}

/** The colour of a project (square) or an area (round), the same wherever it is shown. */
export function SpaceDot({ colour, square, className = "size-2.5" }: { colour?: string | null; square?: boolean; className?: string }) {
  const hue = hueClass(colour);
  return <span aria-hidden className={cx("inline-block shrink-0", square ? "rounded-[3px]" : "rounded-full", hue, hue ? "bg-hue" : "bg-field", className)} />;
}

const HEALTH: Record<Health, { icon: IconName; cls: string; word: string }> = {
  green: { icon: "circle-check", cls: "text-ok", word: "On track" },
  amber: { icon: "triangle-alert", cls: "text-warn", word: "At risk" },
  red: { icon: "circle-x", cls: "text-bad", word: "Off track" },
};
export const HEALTH_WORD: Record<Health, string> = { green: HEALTH.green.word, amber: HEALTH.amber.word, red: HEALTH.red.word };
export function HealthDot({ h, title }: { h: Health; title?: string }) {
  // a different shape for each state, never colour alone (NFR-ACC-3)
  return (
    <span className={cx("inline-flex items-center", HEALTH[h].cls)} title={title ?? HEALTH[h].word}>
      <Icon name={HEALTH[h].icon} className="size-[18px]" />
      <span className="sr-only">{HEALTH[h].word}</span>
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
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-backdrop p-3 pt-[6vh] sm:p-4 sm:pt-[8vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}
        className={cx("panel flex max-h-[84dvh] w-full flex-col overflow-hidden shadow-float", wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-center justify-between gap-4 py-3 pl-5 pr-3 sm:pl-6">
          <h2 className="text-xl font-bold tracking-tight">{title}</h2>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </div>
        <div className="overflow-y-auto px-5 pb-5 pt-1 sm:px-6">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-5 pt-1 sm:px-6">{footer}</div> : null}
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
    <div className="fixed inset-0 z-40 flex justify-end bg-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" className="flex h-full w-full max-w-xl flex-col overflow-hidden bg-surface shadow-float md:my-3 md:mr-3 md:h-[calc(100dvh-24px)] md:rounded-xl">
        <div className="flex items-center justify-between gap-2 py-3 pl-4 pr-3 sm:pl-6">
          <div className="min-w-0 flex-1 text-base font-semibold">{title}</div>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-6 pt-1 sm:px-6">{children}</div>
      </aside>
    </div>
  );
}

/** One view at a time: a soft bar with the chosen part raised. Arrows, Home and End move between them. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // on a phone the chosen tab may be off to the side: bring it into view without moving the page
    const box = ref.current, on = box?.querySelector<HTMLElement>("[aria-selected=true]");
    if (box && on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [value]);
  const onKey = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value);
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const next = (to + tabs.length) % tabs.length;
    onChange(tabs[next].id);
    ref.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div role="tablist" ref={ref} aria-label={label} onKeyDown={onKey}
      className="relative mb-5 flex w-max max-w-full gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1 [scrollbar-width:none]">
      {tabs.map((t) => (
        <button key={t.id} role="tab" type="button" aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)}
          className={cx("min-h-11 shrink-0 whitespace-nowrap rounded-[24px] px-4 text-base font-semibold focus-visible:rounded-[24px] focus-visible:-outline-offset-3",
            value === t.id ? "bg-surface text-ink shadow-sm" : "text-soft hover:text-ink")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A small popover menu (used for "Move to", row actions). Keyboard: Enter/Space opens, Esc closes, arrows move. */
export function Menu({ label, items, buttonClass, align = "right", tone, ariaLabel }: {
  label: ReactNode; items: ({ label: ReactNode; onClick: () => void; danger?: boolean } | "sep")[]; buttonClass?: string; align?: "left" | "right";
  /** set it to look like a button with a small arrow; leave it out for an icon */
  tone?: BtnTone; ariaLabel?: string;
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
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel} title={ariaLabel}
        className={cx(tone ? btn(tone, "sm") : "inline-grid min-h-11 min-w-11 place-items-center rounded-full px-2 text-base text-soft hover:bg-surface-2 hover:text-ink", buttonClass)}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        {label}{tone ? <Icon name="chevron-down" /> : null}
      </button>
      {open && (
        <div role="menu" className={cx("absolute z-30 mt-1 max-h-80 w-max min-w-52 max-w-[min(20rem,calc(100vw-2rem))] overflow-y-auto rounded-lg bg-surface p-2 shadow-float", align === "right" ? "right-0" : "left-0")}>
          {items.map((it, i) =>
            it === "sep" ? <div key={i} className="my-1 hairline" /> : (
              <button key={i} role="menuitem" type="button"
                className={cx("flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-base hover:bg-surface-2 focus:bg-surface-2", it.danger && "text-bad")}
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
      <button type="button" aria-label={ariaLabel ?? "Edit"} className={cx("min-h-11 w-full break-words rounded-sm px-2 text-left hover:bg-surface-2", className)} onClick={() => setEditing(true)}>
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
    <div className="panel px-5 py-4">
      <div className="text-sm font-semibold muted">{label}</div>
      <div className={cx("mt-1 text-xl font-bold tracking-tight tabular-nums", tone === "red" && "text-bad", tone === "amber" && "text-warn", tone === "green" && "text-ok")}>{value}</div>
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


// beside the state colours only rose, blue and indigo are used for kinds, so nothing is mistaken for a warning
const KIND_CLS: Record<Exclude<WorkKind, "task">, string> = {
  commitment: "rj-hue-indigo", deliverable: "rj-hue-blue", followup: "rj-hue-rose",
};
export const KIND_ICON: Record<WorkKind, IconName> = { task: "square-check", commitment: "flag", deliverable: "package", followup: "corner-up-left" };
/**
 * What a task is. Commitments, deliverables and follow-ups get a coloured pill; a plain task is
 * a quiet word, shown on rows so every task visibly has a type. `by` says who decided: the words
 * (auto), the AI, or you.
 */
export function KindBadge({ k, by, plain }: { k: WorkKind; by?: "auto" | "ai" | "user"; plain?: boolean }) {
  const how = by === "ai" ? " (set by AI)" : by === "user" ? " (set by you)" : by === "auto" ? " (worked out from the words)" : "";
  if (k === "task") return plain ? <span title={`Task${how}`} className="whitespace-nowrap">Task</span> : null;
  return (
    <span title={`${KIND_LABEL[k]}${how}`} className={cx(PILL, "whitespace-nowrap bg-hue-soft text-hue", KIND_CLS[k])}>
      <Icon name={KIND_ICON[k]} className="size-4" />{KIND_LABEL[k]}{by === "ai" ? <Icon name="sparkles" className="size-4" /> : null}
    </span>
  );
}

/** A pill the user can switch on; used for quick filters. */
export function Chip({ active, onClick, children, count }: { active?: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button type="button" aria-pressed={!!active} onClick={onClick}
      className={cx("inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors focus-visible:rounded-full [&_svg]:size-[18px]",
        active ? "bg-brand-soft text-brand" : "bg-surface text-ink hover:bg-surface-2")}>
      {children}
      {count != null ? <span className={cx("tabular-nums", active ? "" : "muted")}>{count}</span> : null}
    </button>
  );
}
