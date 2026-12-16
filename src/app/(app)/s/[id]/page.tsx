"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/lib/data/store";
import { Cycles } from "@/components/space/Cycles";
import { Okrs } from "@/components/Okrs";
import { tabsFor, TAB_LABEL, METHODOLOGY_LABEL, type ProjectTab } from "@/lib/methodology";
import { OPEN_FILTER, TaskList } from "@/components/TaskList";
import { Deliverables } from "@/components/Deliverables";
import { Commitments } from "@/components/Commitments";
import { Notes } from "@/components/Notes";
import { Board } from "@/components/space/Board";
import { Backlog, Sprints } from "@/components/space/Sprints";
import { Timeline } from "@/components/space/Timeline";
import { Matrix } from "@/components/space/Matrix";
import { Decisions, Raid, Updates } from "@/components/space/Records";
import { Metrics, Overview, SpacePeople, SpaceSettings } from "@/components/space/Insights";
import { useUi } from "@/components/shell/ui-state";
import { Badge, Button, HealthDot, PageHeader, Spinner, Tabs } from "@/components/ui";
import type { TaskFilters } from "@/lib/types";

/** One project or area (FR-SPC, FR-MTH): its tabs follow its way of working. */
export default function SpacePage() {
  return <Suspense><Space /></Suspense>;
}

function Space() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { data, loading } = useStore();
  const { openQuickAdd } = useUi();
  const [filters, setFilters] = useState<TaskFilters>(OPEN_FILTER);
  const space = data.spaces.find((s) => s.id === id);
  if (loading) return <Spinner />;
  if (!space) return <p className="text-sm muted">This space does not exist, or is in Trash.</p>;
  const tabs = tabsFor(space.methodology, space.kind);
  const tab = (params.get("tab") as ProjectTab) && tabs.includes(params.get("tab") as ProjectTab) ? (params.get("tab") as ProjectTab) : tabs[0];
  const setTab = (t: ProjectTab) => router.replace(`/s/${space.id}?tab=${t}`, { scroll: false });

  return (
    <div>
      <PageHeader
        title={<span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: space.colour }} aria-hidden />{space.name}{space.kind === "project" ? <HealthDot h={space.health} /> : null}</span>}
        sub={<>{space.kind === "project" ? METHODOLOGY_LABEL[space.methodology] : "Personal area"}{space.archived_at ? <Badge className="ml-2">archived</Badge> : null}</>}
        actions={<Button tone="primary" onClick={() => openQuickAdd({ space_id: space.id })}>＋ Task</Button>} />
      <Tabs label="Space sections" value={tab} onChange={setTab} tabs={tabs.map((t) => ({ id: t, label: TAB_LABEL[t] }))} />
      {tab === "overview" ? <Overview space={space} /> : null}
      {tab === "board" ? <Board space={space} /> : null}
      {tab === "backlog" ? <Backlog space={space} /> : null}
      {tab === "sprints" ? <Sprints space={space} /> : null}
      {tab === "cycles" ? <Cycles space={space} /> : null}
      {tab === "okrs" ? <Okrs spaceId={space.id} /> : null}
      {tab === "timeline" ? <Timeline space={space} /> : null}
      {tab === "tasks" ? <TaskList tasks={data.tasks.filter((t) => t.space_id === space.id)} filters={filters} onFilters={setFilters} showSpace={false} hideSpaceFilter spaceId={space.id} /> : null}
      {tab === "matrix" ? <Matrix space={space} /> : null}
      {tab === "deliverables" ? <Deliverables spaceId={space.id} /> : null}
      {tab === "commitments" ? <Commitments spaceId={space.id} /> : null}
      {tab === "raid" ? <Raid space={space} /> : null}
      {tab === "decisions" ? <Decisions spaceId={space.id} /> : null}
      {tab === "updates" ? <Updates space={space} /> : null}
      {tab === "notes" ? <Notes spaceId={space.id} /> : null}
      {tab === "people" ? <SpacePeople space={space} /> : null}
      {tab === "metrics" ? <Metrics space={space} /> : null}
      {tab === "settings" ? <SpaceSettings space={space} /> : null}
    </div>
  );
}
