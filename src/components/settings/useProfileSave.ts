"use client";

import { useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { type Profile } from "@/lib/types";
import { useSession } from "@/components/AuthGate";

/** Saves fields of your profile, then reloads. */
export function useProfileSave() {
  const { reload, toast } = useStore();
  const session = useSession();
  return useCallback(async (fields: Partial<Profile>) => {
    const { error } = await supabase.from("pm_profile").update(fields).eq("owner", session?.user.id ?? "");
    if (error) toast({ text: errorText(error), tone: "error" });
    await reload();
  }, [reload, toast, session]);
}
