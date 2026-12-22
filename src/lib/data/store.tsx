"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../supabase";
import type {
  Commitment, Decision, Deliverable, InboxItem, Link, Note, NotificationRow, Op, Person, Phase, Profile, ProjectPerson,
  RaidItem, SavedView, Space, Sprint, StatusUpdate, Task, WorkflowStatus, Entity, ReportTemplate, TmLink, Review,
  CustomField, Routine, DeliverableReview, DeliverableVersion, WeeklyPlan, CalendarSource, CalendarEvent, Attachment, AiSuggestion,
  Bet, Objective, KeyResult, ReportDraft,
} from "../types";
import { ENTITY_TABLE } from "../types";
import { Refresher, tablesTouched } from "./refresh";

/**
 * All of one person's data, loaded once and kept fresh by Supabase Realtime.
 * At personal scale (NFR-SCL-1: up to 50,000 tasks) this is a few MB and
 * makes every screen instant; writes are optimistic (NFR-PERF-1).
 */

export interface Data {
  profile: Profile | null;
  spaces: Space[];
  statuses: WorkflowStatus[];
  tasks: Task[];
  commitments: Commitment[];
  deliverables: Deliverable[];
  people: Person[];
  projectPeople: ProjectPerson[];
  sprints: Sprint[];
  phases: Phase[];
  raid: RaidItem[];
  decisions: Decision[];
  notes: Note[];
  updates: StatusUpdate[];
  inbox: InboxItem[];
  links: Link[];
  savedViews: SavedView[];
  reportTemplates: ReportTemplate[];
  notifications: NotificationRow[];
  tmLinks: TmLink[];
  reviews: Review[];
  customFields: CustomField[];
  routines: Routine[];
  deliverableReviews: DeliverableReview[];
  deliverableVersions: DeliverableVersion[];
  weeklyPlans: WeeklyPlan[];
  calendarSources: CalendarSource[];
  /** events from 30 days back to 60 days ahead */
  events: CalendarEvent[];
  attachments: Attachment[];
  /** background AI suggestions still waiting for a decision */
  suggestions: AiSuggestion[];
  /** FR-MTH-11 */
  bets: Bet[];
  objectives: Objective[];
  keyResults: KeyResult[];
  /** FR-RPT-12: the last 90 days of scheduled drafts */
  reportDrafts: ReportDraft[];
}

 
type Narrow = (q: any) => any;
const DAY = 86_400_000;
const TABLES: { key: keyof Data; table: string; soft: boolean; narrow?: Narrow }[] = [
  { key: "spaces", table: "pm_space", soft: true },
  { key: "statuses", table: "pm_workflow_status", soft: true },
  { key: "tasks", table: "pm_task", soft: true },
  { key: "commitments", table: "pm_commitment", soft: true },
  { key: "deliverables", table: "pm_deliverable", soft: true },
  { key: "people", table: "pm_person", soft: true },
  { key: "projectPeople", table: "pm_project_person", soft: true },
  { key: "sprints", table: "pm_sprint", soft: true },
  { key: "phases", table: "pm_phase", soft: true },
  { key: "raid", table: "pm_raid_item", soft: true },
  { key: "decisions", table: "pm_decision", soft: true },
  { key: "notes", table: "pm_note", soft: true },
  { key: "updates", table: "pm_status_update", soft: true },
  { key: "inbox", table: "pm_inbox_item", soft: true },
  { key: "links", table: "pm_link", soft: true },
  { key: "savedViews", table: "pm_saved_view", soft: true },
  { key: "reportTemplates", table: "pm_report_template", soft: true },
  { key: "tmLinks", table: "pm_tm_link", soft: false },
  { key: "reviews", table: "pm_review", soft: true },
  { key: "customFields", table: "pm_custom_field", soft: true },
  { key: "routines", table: "pm_routine", soft: true },
  { key: "deliverableReviews", table: "pm_deliverable_review", soft: true },
  { key: "deliverableVersions", table: "pm_deliverable_version", soft: true },
  { key: "weeklyPlans", table: "pm_weekly_plan", soft: true },
  { key: "calendarSources", table: "pm_calendar_source", soft: true },
  { key: "events", table: "pm_calendar_event", soft: true, narrow: (q) => q
      .gte("ends_at", new Date(Date.now() - 30 * DAY).toISOString()).lte("starts_at", new Date(Date.now() + 60 * DAY).toISOString()) },
  { key: "attachments", table: "pm_attachment", soft: true },
  { key: "suggestions", table: "pm_ai_suggestion", soft: false, narrow: (q) => q.eq("status", "pending") },
  { key: "bets", table: "pm_bet", soft: true },
  { key: "objectives", table: "pm_objective", soft: true },
  { key: "keyResults", table: "pm_key_result", soft: true },
  { key: "reportDrafts", table: "pm_report_draft", soft: false, narrow: (q) => q
      .gte("created_at", new Date(Date.now() - 90 * DAY).toISOString()).order("created_at", { ascending: false }) },
];

const ENTITY_KEY: Partial<Record<Entity, keyof Data>> = {
  task: "tasks", space: "spaces", status: "statuses", person: "people", project_person: "projectPeople", sprint: "sprints",
  phase: "phases", deliverable: "deliverables", commitment: "commitments", link: "links", raid: "raid", decision: "decisions",
  note: "notes", update: "updates", inbox: "inbox", saved_view: "savedViews", report_template: "reportTemplates", review: "reviews",
  custom_field: "customFields", routine: "routines", deliverable_review: "deliverableReviews",
  deliverable_version: "deliverableVersions", weekly_plan: "weeklyPlans", calendar_source: "calendarSources", attachment: "attachments",
  bet: "bets", objective: "objectives", key_result: "keyResults",
};

/** PostgREST returns at most 1000 rows per request; page through. */
export async function fetchAll<T>(table: string, build?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    let q = supabase.from(table).select("*");
    if (build) q = build(q);
    // a fixed order, or rows can repeat or go missing between pages
    const { data, error } = await q.order("id").range(from, from + page - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < page) break;
  }
  return out;
}

const ALL_TABLES = [...TABLES.map((t) => t.table), "pm_notification", "pm_profile"];

/** Reads [tables] and returns the parts of [Data] they hold. */
async function loadTables(tables: string[]): Promise<Partial<Data>> {
  const d: Record<string, unknown> = {};
  await Promise.all(tables.map(async (table) => {
    if (table === "pm_profile") {
      const { data, error } = await supabase.from(table).select("*").maybeSingle();
      if (error) throw new Error(`${table}: ${error.message}`);
      d.profile = data ?? null;
    } else if (table === "pm_notification") {
      const { data, error } = await supabase.from(table).select("*").order("fire_at", { ascending: false }).limit(100);
      if (error) throw new Error(`${table}: ${error.message}`);
      d.notifications = data ?? [];
    } else {
      const t = TABLES.find((x) => x.table === table);
      if (t) d[t.key] = await fetchAll(t.table, (q) => {
        const base = t.soft ? q.is("deleted_at", null) : q;
        return t.narrow ? t.narrow(base) : base;
      });
    }
  }));
  return d as Partial<Data>;
}

const loadAll = async () => (await loadTables(ALL_TABLES)) as Data;

const EMPTY: Data = {
  profile: null, spaces: [], statuses: [], tasks: [], commitments: [], deliverables: [], people: [], projectPeople: [],
  sprints: [], phases: [], raid: [], decisions: [], notes: [], updates: [], inbox: [], links: [], savedViews: [],
  reportTemplates: [], notifications: [], tmLinks: [], reviews: [], customFields: [], routines: [], deliverableReviews: [],
  deliverableVersions: [], weeklyPlans: [], calendarSources: [], events: [], attachments: [], suggestions: [],
  bets: [], objectives: [], keyResults: [], reportDrafts: [],
};

// ---------------------------------------------------------------------------
// Toasts with undo
// ---------------------------------------------------------------------------
export interface Toast { id: number; text: string; undo?: () => void; tone?: "error" | "ok" }

interface Ctx {
  data: Data;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  apply: (ops: Op[], opts?: ApplyOptions) => Promise<ApplyResult | null>;
  undo: (changesetId: string) => Promise<void>;
  toasts: Toast[];
  toast: (t: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

export interface ApplyOptions { label?: string; actor?: "user" | "ai" | "import" | "rule"; source?: string; aiCall?: string | null; quiet?: boolean }
export interface ApplyResult { changeset_id: string; results: { id: string; entity: string; changed: boolean }[] }

const DataCtx = createContext<Ctx | null>(null);

export function errorText(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  const code = (e as { code?: string })?.code;
  if (code === "PM409" || /changed elsewhere/.test(msg)) return "This changed elsewhere; the latest version is loaded. Try again.";
  if (code === "PM401") return "Enter your password again to do this.";
  return msg;
}

function optimistic(prev: Data, ops: Op[]): Data {
  const next: Data = { ...prev };
  const now = new Date().toISOString();
  for (const op of ops) {
    const key = ENTITY_KEY[op.entity];
    if (!key) continue;
    const list = [...((next[key] as unknown as { id: string }[]) ?? [])] as Record<string, unknown>[];
    if (op.op === "create") {
      list.push({ id: op.id, created_at: now, updated_at: now, deleted_at: null, row_version: 1, tags: [], attendee_ids: [], custom: {}, options: [], items: [], outcomes: [], retro_items: [], ...op.fields });
    } else if (op.op === "update") {
      const i = list.findIndex((r) => r.id === op.id);
      if (i >= 0) {
        const fields: Record<string, unknown> = { ...op.fields };
        if (op.entity === "task" && typeof fields.status_id === "string") {
          const st = prev.statuses.find((s) => s.id === fields.status_id);
          if (st) fields.category = st.category;
        }
        list[i] = { ...list[i], ...Object.fromEntries(Object.entries(fields).filter(([k]) => !k.startsWith("_"))), updated_at: now };
      }
    } else if (op.op === "delete") {
      const i = list.findIndex((r) => r.id === op.id);
      if (i >= 0) list.splice(i, 1);
    }
    (next as unknown as Record<string, unknown>)[key] = list;
  }
  return next;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["all"], queryFn: loadAll, staleTime: 60_000 });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq.current;
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.undo ? 8000 : 4000);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((x) => x.filter((y) => y.id !== id)), []);

  const reload = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ["all"] });
  }, [qc]);

  // After a change only the tables it touched are read again, not all of them
  const live = useRef(false);
  const [refresher] = useState(() => new Refresher({
    read: loadTables as (t: string[]) => Promise<Record<string, unknown>>,
    merge: (part) => qc.setQueryData<Data>(["all"], (d) => (d ? { ...d, ...part } : d)),
    all: () => void qc.invalidateQueries({ queryKey: ["all"] }),
    busy: () => qc.isFetching({ queryKey: ["all"] }) > 0,
  }));

  // Realtime: phone syncs, other tabs and devices
  useEffect(() => {
    let dropped = false;
    const ch = supabase.channel("pm-all");
    for (const t of ALL_TABLES) {
      ch.on("postgres_changes", { event: "*", schema: "public", table: t }, () => refresher.mark([t]));
    }
    ch.subscribe((status) => {
      live.current = status === "SUBSCRIBED";
      if (!live.current) dropped = true;
      else if (dropped) {
        // what changed while the connection was down was never announced
        dropped = false;
        void qc.invalidateQueries({ queryKey: ["all"] });
      }
    });
    return () => {
      live.current = false;
      refresher.stop();
      supabase.removeChannel(ch);
    };
  }, [qc, refresher]);

  const undo = useCallback(async (changesetId: string) => {
    const { error } = await supabase.rpc("pm_undo_changeset", { p_id: changesetId });
    if (error) toast({ text: errorText(error), tone: "error" });
    else toast({ text: "Undone", tone: "ok" });
    await reload();
  }, [reload, toast]);

  const apply = useCallback(async (ops: Op[], opts: ApplyOptions = {}) => {
    if (!ops.length) return null;
    // ids are made here so the screen and later ops can refer to new rows at once
    const withIds = ops.map((o) => (o.op === "create" && !o.id ? { ...o, id: crypto.randomUUID() } : o));
    const prev = qc.getQueryData<Data>(["all"]);
    if (prev) qc.setQueryData<Data>(["all"], optimistic(prev, withIds));
    refresher.writeStarted();
    const { data, error } = await supabase.rpc("pm_apply_changeset", {
      p_ops: withIds, p_actor: opts.actor ?? "user", p_source: opts.source ?? "app", p_label: opts.label ?? null, p_ai_call: opts.aiCall ?? null,
    }).then((r) => r, (e: unknown) => ({ data: null, error: e as { message: string } }));
    refresher.writeEnded();
    if (error) {
      if (prev) qc.setQueryData(["all"], prev);
      toast({ text: errorText(error), tone: "error" });
      await reload();
      return null;
    }
    const res = data as ApplyResult;
    if (!opts.quiet) toast({ text: opts.label ?? "Saved", undo: () => undo(res.changeset_id) });
    // without realtime nothing would tell us what else the change set off
    if (live.current) refresher.mark(tablesTouched(withIds));
    else void qc.invalidateQueries({ queryKey: ["all"] });
    return res;
  }, [qc, toast, undo, reload, refresher]);

  const value = useMemo<Ctx>(() => ({
    data: q.data ?? EMPTY,
    loading: q.isLoading,
    error: q.error ? String((q.error as Error).message) : null,
    reload, apply, undo, toasts, toast, dismiss,
  }), [q.data, q.isLoading, q.error, reload, apply, undo, toasts, toast, dismiss]);

  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}

export function useStore(): Ctx {
  const c = useContext(DataCtx);
  if (!c) throw new Error("useStore outside DataProvider");
  return c;
}
export const useData = () => useStore().data;

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export { ENTITY_TABLE };
