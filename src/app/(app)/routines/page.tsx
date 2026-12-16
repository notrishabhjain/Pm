"use client";

import { useStore } from "@/lib/data/store";
import { Routines } from "@/components/Routines";
import { PageHeader, Spinner } from "@/components/ui";

/** FR-PLN-5: every routine, across spaces. */
export default function RoutinesPage() {
  const { loading } = useStore();
  if (loading) return <Spinner />;
  return (
    <div className="max-w-3xl">
      <PageHeader title="Routines" sub="Checklists that come round on their own" />
      <Routines />
    </div>
  );
}
