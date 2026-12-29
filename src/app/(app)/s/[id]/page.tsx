"use client";

import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/lib/data/store";
import { tabsFor, TAB_LABEL, METHODOLOGY_LABEL, type ProjectTab } from "@/lib/methodology";
import { OPEN_FILTER, TaskList } from "@/components/TaskList";
import { useUi } from "@/components/shell/ui-state";
import { Badge, Button, HealthDot, Icon, PageHeader, SpaceDot, Spinner, Tabs } from "@/components/ui";
import type { TaskFilters } from "@/lib/types";

// Each tab is fetched when it is opened, so a project opens as fast as a plain list.
const Cycles = dynamic(() => import("@/components/space/Cycles").then((m) => m.Cycles), { loading: () => <Spinner /> });
const Okrs = dynamic(() => import("@/components/Okrs").then((m) => m.Okrs), { loading: () => <Spinner /> });
const Deliverables = dynamic(() => import("@/components/Deliverables").then((m) => m.Deliverables), { loading: () => <Spinner /> });
const Commitments = dynamic(() => import("@/components/Commitments").then((m) => m.Commitments), { loading: () => <Spinner /> });
const Notes = dynamic(() => import("@/components/Notes").then((m) => m.Notes), { loading: () => <Spinner /> });
const Board = dynamic(() => import("@/components/space/Board").then((m) => m.Board), { loading: () => <Spinner /> });
const Backlog = dynamic(() => import("@/components/space/Sprints").then((m) => m.Backlog), { loading: () => <Spinner /> });
const Sprints = dynamic(() => import("@/components/space/Sprints").then((m) => m.Sprints), { loading: () => <Spinner /> });
const Timeline = dynamic(() => import("@/components/space/Timeline").then((m) => m.Timeline), { loading: () => <Spinner /> });
const Matrix = dynamic(() => import("@/components/space/Matrix").then((m) => m.Matrix), { loading: () => <Spinner /> });
const Decisions = dynamic(() => import("@/components/space/Records").then((m) => m.Decisions), { loading: () => <Spinner /> });
const Raid = dynamic(() => import("@/components/space/Records").then((m) => m.Raid), { loading: () => <Spinner /> });
const Updates = dynamic(() => import("@/components/space/Records").then((m) => m.Updates), { loading: () => <Spinner /> });
const Metrics = dynamic(() => import("@/components/space/Insights").then((m) => m.Metrics), { loading: () => <Spinner /> });
const Overview = dynamic(() => import("@/components/space/Insights").then((m) => m.Overview), { loading: () => <Spinner /> });
const SpacePeople = dynamic(() => import("@/components/space/Insights").then((m) => m.SpacePeople), { loading: () => <Spinner /> });
const SpaceSettings = dynamic(() => import("@/components/space/Insights").then((m) => m.SpaceSettings), { loading: () => <Spinner /> });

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
  if (!space) return <p className="text-base muted">This space does not exist, or is in Trash.</p>;
  const tabs = tabsFor(space.methodology, space.kind);
  const tab = (params.get("tab") as ProjectTab) && tabs.includes(params.get("tab") as ProjectTab) ? (params.get("tab") as ProjectTab) : tabs[0];
  const setTab = (t: ProjectTab) => router.replace(`/s/${space.id}?tab=${t}`, { scroll: false });

  return (
    <div>
      <PageHeader
        title={<span className="flex items-center gap-2"><SpaceDot colour={space.colour} square={space.kind === "project"} className="size-4" />{space.name}{space.kind === "project" ? <HealthDot h={space.health} /> : null}</span>}
        sub={<>{space.kind === "project" ? METHODOLOGY_LABEL[space.methodology] : "Personal area"}{space.archived_at ? <Badge className="ml-2">archived</Badge> : null}</>}
        actions={<Button tone="primary" onClick={() => openQuickAdd({ space_id: space.id })}><Icon name="plus" /> Task</Button>} />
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
