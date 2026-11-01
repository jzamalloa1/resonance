"use client";

import { Fingerprint, Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { AuthCard, Divider, FormError, safeNext } from "./auth-card";

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"passkey" | "password" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const done = () => {
    router.replace(next);
    router.refresh();
  };

  // Passkey autofill: the browser offers saved passkeys in the email field's
  // suggestions, so a returning user signs in with one tap. Armed once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: arm the autofill once
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!(await PublicKeyCredential.isConditionalMediationAvailable?.())) return;
      const res = await authClient.signIn.passkey({ autoFill: true });
      if (!cancelled && res?.data) done();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function withPasskey() {
    setBusy("passkey");
    setError(null);
    const res = await authClient.signIn.passkey();
    setBusy(null);
    if (res?.error) setError(res.error.message || "That passkey didn't work. Try again or use your password.");
    else done();
  }

  async function withPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy("password");
    setError(null);
    const res = await authClient.signIn.email({ email, password });
    setBusy(null);
    if (res.error) setError(res.error.message || "Email or password is incorrect.");
    else done();
  }

  return (
    <AuthCard title="Welcome back" subtitle="Sign in to pick up where your analysis left off.">
      <Button variant="primary" size="lg" className="w-full" onClick={withPasskey} disabled={busy !== null}>
        {busy === "passkey" ? <Loader2 className="animate-spin" /> : <Fingerprint />}
        Sign in with a passkey
      </Button>
      <Divider label="or with email" />
      <form onSubmit={withPassword} className="space-y-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username webauthn"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <FormError message={error} />
        <Button type="submit" variant="outline" size="lg" className="w-full" disabled={busy !== null}>
          {busy === "password" ? <Loader2 className="animate-spin" /> : <Mail />}
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-[13px] text-muted">
        New to Resonance?{" "}
        <Link
          href={`/signup${next !== "/explore" ? `?next=${encodeURIComponent(next)}` : ""}`}
          className="font-medium text-accent-strong hover:underline"
        >
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
