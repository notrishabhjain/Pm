"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Commitments } from "@/components/Commitments";
import { PageHeader } from "@/components/ui";

export default function CommitmentsPage() {
  return <Suspense><Inner /></Suspense>;
}

function Inner() {
  const params = useSearchParams();
  return (
    <div>
      <PageHeader title="Commitments" sub="Promises you made and promises made to you, with every date change kept." />
      <Commitments focusId={params.get("id")} />
    </div>
  );
}
