"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { BuildArgs } from "@/lib/ai/context";

/** Screen-level state shared by the shell: drawers, dialogs and the AI panel. */

export interface AiOpen extends BuildArgs {
  action: string;
  title?: string;
  /** show a text box for the user's own words */
  ask?: string;
  /** receive a text answer (e.g. a report narrative) */
  onText?: (text: string) => void;
}

/** Whose follow-up message to write: a task, or a promise. */
export type FollowUpOpen = { task: string } | { commitment: string };

interface Ui {
  taskId: string | null;
  openTask: (id: string | null) => void;
  quickAdd: { open: boolean; preset?: Record<string, unknown> };
  openQuickAdd: (preset?: Record<string, unknown>) => void;
  closeQuickAdd: () => void;
  commandOpen: boolean;
  setCommandOpen: (v: boolean) => void;
  ai: AiOpen | null;
  openAi: (a: AiOpen | null) => void;
  followUp: FollowUpOpen | null;
  openFollowUp: (f: FollowUpOpen | null) => void;
}

const UiCtx = createContext<Ui | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [taskId, openTask] = useState<string | null>(null);
  const [quickAdd, setQuickAdd] = useState<Ui["quickAdd"]>({ open: false });
  const [commandOpen, setCommandOpen] = useState(false);
  const [ai, openAi] = useState<AiOpen | null>(null);
  const [followUp, openFollowUp] = useState<FollowUpOpen | null>(null);
  const openQuickAdd = useCallback((preset?: Record<string, unknown>) => setQuickAdd({ open: true, preset }), []);
  const closeQuickAdd = useCallback(() => setQuickAdd({ open: false }), []);
  const v = useMemo(() => ({ taskId, openTask, quickAdd, openQuickAdd, closeQuickAdd, commandOpen, setCommandOpen, ai, openAi, followUp, openFollowUp }),
    [taskId, quickAdd, openQuickAdd, closeQuickAdd, commandOpen, ai, followUp]);
  return <UiCtx.Provider value={v}>{children}</UiCtx.Provider>;
}

export function useUi(): Ui {
  const c = useContext(UiCtx);
  if (!c) throw new Error("useUi outside UiProvider");
  return c;
}
