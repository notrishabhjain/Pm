"use client";

import { useCallback } from "react";
import { useStore } from "./store";
import { itemTitle, openItemTest, statusFor, statusesOf } from "./select";
import { newlyUnblocked } from "../deps";
import { rankBetween, compareRank } from "../rank";
import type { Category, Task } from "../types";

/** Common task changes, each one change set through the one door. */
export function useTaskActions() {
  const { data, apply, toast } = useStore();

  const update = useCallback((t: Pick<Task, "id">, fields: Record<string, unknown>, label?: string) =>
    apply([{ op: "update", entity: "task", id: t.id, fields }], { label }), [apply]);

  const setCategory = useCallback((t: Task, category: Category, label?: string) => {
    const sid = statusFor(data, t.space_id, category);
    return update(t, sid ? { status_id: sid } : { category }, label ?? (category === "done" ? `Done: ${t.title}` : undefined));
  }, [data, update]);

  const complete = useCallback(async (t: Task) => {
    const finishing = t.category !== "done";
    const res = await setCategory(t, finishing ? "done" : "todo");
    // FR-TSK-7: say what finishing this unblocked
    if (res && finishing) {
      const freed = newlyUnblocked(t.id, data.links, openItemTest(data, t.id));
      if (freed.length) toast({ text: `Unblocked: ${freed.map((id) => itemTitle(data, id)).join(", ")}`, tone: "ok" });
    }
    return res;
  }, [setCategory, data, toast]);

  const moveToSpace = useCallback((t: Task, spaceId: string | null) => {
    if (t.space_id === spaceId) return Promise.resolve(null);
    const st = spaceId ? statusesOf(data, spaceId) : [];
    const same = st.find((s) => s.category === t.category) ?? st[0];
    const last = data.tasks.filter((x) => x.space_id === spaceId && !x.deleted_at).sort(compareRank).at(-1);
    const name = spaceId ? data.spaces.find((s) => s.id === spaceId)?.name : "Unfiled";
    return update(t, { space_id: spaceId, status_id: same?.id ?? null, sprint_id: null, rank: rankBetween(last?.rank, null) }, `Moved to ${name}`);
  }, [data, update]);

  const remove = useCallback((t: Pick<Task, "id" | "title">) =>
    apply([{ op: "delete", entity: "task", id: t.id }], { label: `Moved to Trash: ${t.title}` }), [apply]);

  return { update, setCategory, complete, moveToSpace, remove };
}
