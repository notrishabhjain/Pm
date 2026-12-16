"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Notes } from "@/components/Notes";
import { PageHeader } from "@/components/ui";

export default function NotesPage() {
  return <Suspense><Inner /></Suspense>;
}

function Inner() {
  const params = useSearchParams();
  return (
    <div>
      <PageHeader title="Notes" sub="Meeting notes and anything else. Turn any line into a task, promise or decision." />
      <Notes focusId={params.get("id")} eventId={params.get("event")} />
    </div>
  );
}
