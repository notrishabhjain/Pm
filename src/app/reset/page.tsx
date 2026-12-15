"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isConfigured, supabase } from "@/lib/supabase";
import { ConfigMissing } from "@/components/AuthGate";
import { Button, Field, Input } from "@/components/ui";

/** Set a new password from the emailed link (FR-AUTH-3). */
export default function ResetPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isConfigured) return;
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => { if (e === "PASSWORD_RECOVERY" || s) setReady(true); });
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true); });
    return () => sub.subscription.unsubscribe();
  }, []);

  if (!isConfigured) return <ConfigMissing />;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 10) { setMsg("Use at least 10 characters."); return; }
    if (pw !== pw2) { setMsg("The two passwords differ."); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setMsg(error.message);
    else router.replace("/");
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={save} className="panel w-full max-w-sm space-y-3 p-6">
        <h1 className="text-lg font-semibold">Choose a new password</h1>
        {!ready ? <p className="text-sm muted">Open this page from the link in the reset email.</p> : (
          <>
            <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
            <Field label="Again"><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
            <Button tone="primary" type="submit" className="w-full" disabled={busy}>Save password</Button>
          </>
        )}
        {msg ? <p role="alert" className="text-sm text-red-600">{msg}</p> : null}
      </form>
    </main>
  );
}
