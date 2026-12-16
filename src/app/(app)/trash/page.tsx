"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Trash moved into Discarded; old links still land in the right place. */
export default function TrashPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/discarded?tab=deleted"); }, [router]);
  return null;
}
