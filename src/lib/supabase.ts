import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * The browser's only connection: the public URL and anon key, with
 * row-level security doing the protecting. A missing setting is shown on
 * screen (see ConfigMissing), never a failed build - as in TaskMind.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const missingConfig: string[] = [
  ...(url ? [] : ["NEXT_PUBLIC_SUPABASE_URL"]),
  ...(anon ? [] : ["NEXT_PUBLIC_SUPABASE_ANON_KEY"]),
];
export const isConfigured = missingConfig.length === 0;

export const supabase: SupabaseClient = createClient(url || "http://localhost:54321", anon || "missing", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
