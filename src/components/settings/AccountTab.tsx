"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { useSession } from "@/components/AuthGate";
import { Button, Card, Field, Input } from "@/components/ui";

export function AccountTab() {
  const session = useSession();
  const router = useRouter();
  const { toast } = useStore();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [factors, setFactors] = useState<{ id: string; status: string }[]>([]);
  const loadFactors = useCallback(async () => {
    const f = await supabase.auth.mfa.listFactors();
    setFactors((f.data?.totp ?? []).map((x) => ({ id: x.id, status: x.status })));
  }, []);
  useEffect(() => { void loadFactors(); }, [loadFactors]);

  const changePw = async () => {
    if (pw.length < 10) { toast({ text: "Use at least 10 characters.", tone: "error" }); return; }
    const { error: e1 } = await supabase.auth.signInWithPassword({ email: session?.user.email ?? "", password: cur });
    if (e1) { toast({ text: "The current password is not right.", tone: "error" }); return; }
    const { error } = await supabase.auth.updateUser({ password: pw });
    toast({ text: error ? error.message : "Password changed. TaskMind on the phone uses the same password.", tone: error ? "error" : "ok" });
    setCur(""); setPw("");
  };
  const startEnroll = async () => {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "PM Workspace" });
    if (error) { toast({ text: error.message, tone: "error" }); return; }
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };
  const verify = async () => {
    if (!enroll) return;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) { toast({ text: "That code did not work.", tone: "error" }); return; }
    setEnroll(null); setCode("");
    toast({ text: "Two-factor sign-in is on.", tone: "ok" });
    void loadFactors();
  };
  const verified = factors.filter((f) => f.status === "verified");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Password">
        <div className="space-y-2">
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Button tone="primary" onClick={changePw} disabled={!cur || !pw}>Change password</Button>
        </div>
      </Card>
      <Card title="Two-factor sign-in">
        {verified.length ? (
          <div className="space-y-2 text-base">
            <p>On. You are asked for a code from your authenticator app when you sign in.</p>
            <Button tone="ghost" onClick={async () => { for (const f of verified) await supabase.auth.mfa.unenroll({ factorId: f.id }); void loadFactors(); }}>Turn off</Button>
          </div>
        ) : enroll ? (
          <div className="space-y-2 text-base">
            <p>Scan this with an authenticator app, then type the code it shows.</p>
            <img src={enroll.qr} alt="QR code for your authenticator app" className="h-40 w-40 bg-surface p-1" />
            <p className="break-all text-sm muted">Or enter: {enroll.secret}</p>
            <Input inputMode="numeric" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
            <Button tone="primary" onClick={verify}>Verify</Button>
          </div>
        ) : (
          <div className="space-y-2 text-base"><p className="muted">Off. Recommended, because this app can hold an AI key.</p><Button onClick={startEnroll}>Turn on</Button></div>
        )}
      </Card>
      <Card title="Sessions">
        <p className="mb-2 text-base muted">Signed in as {session?.user.email}.</p>
        <div className="flex gap-2">
          <Button onClick={async () => { await supabase.auth.signOut({ scope: "local" }); router.replace("/login"); }}>Sign out</Button>
          <Button tone="danger" onClick={async () => { await supabase.auth.signOut({ scope: "global" }); router.replace("/login"); }}>Sign out everywhere</Button>
        </div>
        <p className="mt-2 text-sm muted">“Sign out” ends only this browser. “Everywhere” also ends the TaskMind web page and the phone’s sync — the phone then shows “Signed out by the server” until you sign in again there.</p>
      </Card>
    </div>
  );
}
