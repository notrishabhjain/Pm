"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { isConfigured, missingConfig, supabase } from "@/lib/supabase";
import { Spinner } from "./ui";

const SessionCtx = createContext<Session | null>(null);
export const useSession = () => useContext(SessionCtx);

export function ConfigMissing() {
  return (
    <main className="mx-auto max-w-lg p-8">
      <div className="panel p-6">
        <h1 className="mb-2 text-lg font-semibold">Settings needed</h1>
        <p className="mb-3 text-base muted">This deployment is missing its Supabase settings, so it cannot sign you in yet. Add these environment variables in Vercel (or <code>.env.local</code>) and redeploy:</p>
        <ul className="mb-3 list-disc pl-5 font-mono text-base">
          {missingConfig.map((m) => <li key={m}>{m}</li>)}
        </ul>
        <p className="text-base muted">Use the same Supabase project as TaskMind. See SETUP.md for the full steps.</p>
      </div>
    </main>
  );
}

/** Signed-in gate (FR-AUTH-1). Sign-up is closed: the account is made in the Supabase dashboard. */
export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session === null) router.replace("/login");
    if (!session) return;
    let cancelled = false;
    // first sign-in creates the profile and the four personal spaces (FR-SPC-6)
    supabase.rpc("pm_bootstrap").then(({ error }) => {
      if (cancelled) return;
      if (error) setBootError(error.message);
      setReady(true);
      // routines whose date has come create their checklists now, not only on the hourly job (FR-PLN-5)
      if (!error) void supabase.rpc("pm_run_my_routines");
    });
    return () => { cancelled = true; };
  }, [session, router]);

  if (!isConfigured) return <ConfigMissing />;
  if (!session || !ready) {
    return <div className="flex h-screen items-center justify-center"><Spinner label={session === null ? "Going to sign in" : "Loading your workspace"} /></div>;
  }
  return (
    <SessionCtx.Provider value={session}>
      {bootError ? (
        <div role="alert" className="bg-bad-soft px-4 py-2 text-base text-bad">
          The database is not ready: {bootError}. Run the migrations (see SETUP.md).
        </div>
      ) : null}
      {children}
    </SessionCtx.Provider>
  );
}
