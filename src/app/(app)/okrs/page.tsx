"use client";

import { useStore } from "@/lib/data/store";
import { Okrs } from "@/components/Okrs";
import { PageHeader, Spinner } from "@/components/ui";

/** FR-MTH-11: every objective, across projects and personal areas. */
export default function OkrsPage() {
  const { loading } = useStore();
  if (loading) return <Spinner />;
  return (
    <div>
      <PageHeader title="OKRs" sub="Objectives and the key results that show progress" />
      <Okrs />
    </div>
  );
}
