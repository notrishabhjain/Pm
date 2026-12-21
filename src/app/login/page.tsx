"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isConfigured, supabase } from "@/lib/supabase";
import { ConfigMissing } from "@/components/AuthGate";
import { Button, Field, Input } from "@/components/ui";

/**
 * Sign in (FR-AUTH-1..4): email and password, then a one-time code when
 * two-factor is on. No sign-up: the account is created in the Supabase
 * dashboard, the same account TaskMind uses.
 */
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal.data?.nextLevel === "aal2" && aal.data.currentLevel !== "aal2") {
        const f = await supabase.auth.mfa.listFactors();
        setFactorId(f.data?.totp?.[0]?.id ?? null);
      } else router.replace("/");
    });
  }, [router]);

  if (!isConfigured) return <ConfigMissing />;

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setBusy(false);
      // the same words for a wrong email or password (NFR-SEC: no account probing)
      setMsg({ tone: "error", text: error.status === 429 ? "Too many tries. Wait a minute and try again." : "That email and password do not match." });
      return;
    }
    const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.data?.nextLevel === "aal2" && aal.data.currentLevel !== "aal2") {
      const f = await supabase.auth.mfa.listFactors();
      setFactorId(f.data?.totp?.[0]?.id ?? null);
      setBusy(false);
      return;
    }
    router.replace("/");
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) setMsg({ tone: "error", text: "That code did not work. Check your authenticator app and try again." });
    else router.replace("/");
  };

  const forgot = async () => {
    if (!email.trim()) { setMsg({ tone: "error", text: "Type your email first." }); return; }
    setBusy(true);
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset` });
    setBusy(false);
    setMsg({ tone: "ok", text: "If that email has an account, a reset link is on its way." });
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="panel w-full max-w-sm p-6">
        <div className="mb-5 flex items-center gap-2">
          <img src="/icons/icon-192.png" alt="" className="h-8 w-8 rounded-lg" />
          <h1 className="text-lg font-semibold">PM Workspace</h1>
        </div>
        {!factorId ? (
          <form onSubmit={signIn} className="space-y-3">
            <Field label="Email"><Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Button tone="primary" type="submit" className="w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
            <button type="button" className="w-full text-center text-xs text-brand-600 hover:underline" onClick={forgot} disabled={busy}>Forgot password?</button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-3">
            <p className="text-sm muted">Enter the 6-digit code from your authenticator app.</p>
            <Field label="Code"><Input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <Button tone="primary" type="submit" className="w-full" disabled={busy}>Verify</Button>
            <button type="button" className="w-full text-center text-xs muted hover:underline" onClick={async () => { await supabase.auth.signOut({ scope: "local" }); setFactorId(null); }}>Use another account</button>
          </form>
        )}
        {msg ? <p role="alert" className={`mt-3 text-sm ${msg.tone === "error" ? "text-red-600" : "text-emerald-700"}`}>{msg.text}</p> : null}
        <p className="mt-5 text-xs muted">Uses your TaskMind account. There is no sign-up here.</p>
      </div>
    </main>
  );
}
