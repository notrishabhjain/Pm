"use client";

import { useState } from "react";
import { useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { addDays, todayIn, toZoned } from "@/lib/dates";
import { Deliverables } from "@/components/Deliverables";
import { PageHeader, Select } from "@/components/ui";

/** Deliverables across projects (FR-DEL-5): what is due soon and what awaits sign-off. */
export default function DeliverablesPage() {
  const { data } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [range, setRange] = useState("14");
  const list = data.deliverables.filter((d) => {
    if (range === "review") return d.status === "in_review" || d.status === "delivered";
    if (range === "all") return true;
    if (["accepted", "dropped"].includes(d.status)) return false;
    if (!d.due_at) return false;
    return toZoned(d.due_at, tz).date <= addDays(today, Number(range));
  });
  return (
    <div>
      <PageHeader title="Deliverables" sub="Across all projects." actions={
        <Select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Show">
          <option value="14">Due in the next 14 days (and overdue)</option>
          <option value="30">Due in the next 30 days</option>
          <option value="review">Awaiting review or acceptance</option>
          <option value="all">All</option>
        </Select>
      } />
      <Deliverables list={list} />
    </div>
  );
}
