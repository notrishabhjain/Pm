"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { errorText } from "@/lib/data/store";
import type { PhoneSyncResult, PhoneSyncStatus } from "@/lib/syncText";

const EMPTY: PhoneSyncStatus = { connected: false, paused: false, waiting: 0, last_phone_sync: null };

/** Polled every 30 s so the header chip is honest without anyone pressing anything. */
export function usePhoneSync() {
  return useQuery({
    queryKey: ["tm-sync"],
    staleTime: 15_000,
    refetchInterval: 30_000,
    queryFn: async (): Promise<PhoneSyncStatus> => {
      const { data, error } = await supabase.rpc("pm_tm_sync_status");
      return error || !data ? EMPTY : { ...EMPTY, ...(data as Partial<PhoneSyncStatus>) };
    },
  });
}

/** Sync now: reconcile every linked task both ways and queue anything new, in one click. */
export function useSyncNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<PhoneSyncResult> => {
      const { data, error } = await supabase.rpc("pm_tm_sync_now");
      if (error) throw new Error(errorText(error));
      return { ...EMPTY, ...((data ?? {}) as Partial<PhoneSyncResult>) };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["all"] });
      void qc.invalidateQueries({ queryKey: ["tm-sync"] });
      void qc.invalidateQueries({ queryKey: ["tm-maybes"] });
    },
  });
}
