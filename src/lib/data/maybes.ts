"use client";

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import type { TmMaybe } from "@/lib/types";

/** TaskMind's "maybes" waiting for a yes or no (FR-SYN-9). Shared by the sidebar badge, Today and the review screen. */
export function useMaybes() {
  return useQuery({
    queryKey: ["tm-maybes"],
    staleTime: 60_000,
    queryFn: async (): Promise<TmMaybe[]> => {
      const { data, error } = await supabase.rpc("pm_tm_maybes");
      return error ? [] : ((data ?? []) as TmMaybe[]);
    },
  });
}

/** Maybes that were turned down, here or on the phone. */
export function useDiscardedMaybes() {
  return useQuery({
    queryKey: ["tm-discarded"],
    staleTime: 60_000,
    queryFn: async (): Promise<TmMaybe[]> => {
      const { data, error } = await supabase.rpc("pm_tm_discarded");
      return error ? [] : ((data ?? []) as TmMaybe[]);
    },
  });
}

/** Things that need a yes or no from you: TaskMind maybes and captured items. Filing is never counted; it can wait. */
export function useReviewCount(): number {
  const { data } = useStore();
  const maybes = useMaybes();
  return data.inbox.filter((i) => !i.triaged_at).length + (maybes.data?.length ?? 0);
}
