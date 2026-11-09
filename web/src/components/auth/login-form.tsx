"use client";

import { Fingerprint, Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { AuthCard, Divider, emailProblem, Field, FormError, focusFirst, safeNext } from "./auth-card";

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"passkey" | "password" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<{ email?: string; password?: string }>({});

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
    setError(null);
    const found = { email: emailProblem(email), password: password ? undefined : "Enter your password." };
    setProblems(found);
    if (found.email || found.password) return focusFirst(found);
    setBusy("password");
    const res = await authClient.signIn.email({ email: email.trim(), password });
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
      <form onSubmit={withPassword} noValidate className="space-y-3.5">
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="username webauthn"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setProblems((p) => ({ ...p, email: undefined }));
          }}
          placeholder="you@company.com"
          error={problems.email}
        />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setProblems((p) => ({ ...p, password: undefined }));
          }}
          error={problems.password}
        />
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
