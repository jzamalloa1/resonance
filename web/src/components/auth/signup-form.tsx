"use client";

import { ArrowRight, Check, Fingerprint, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { AuthCard, emailProblem, Field, FormError, focusFirst, safeNext } from "./auth-card";

/**
 * Two steps: create the account (email + password), then offer a passkey on
 * this device so every later sign-in is one touch.
 */
const MIN_PASSWORD = 10;

export function SignupForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [step, setStep] = useState<"account" | "passkey">("account");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<{ name?: string; email?: string; password?: string }>({});

  const finish = () => {
    router.replace(next);
    router.refresh();
  };

  async function createAccount(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const found = {
      name: name.trim() ? undefined : "Enter your name.",
      email: emailProblem(email),
      password: !password
        ? "Choose a password."
        : password.length < MIN_PASSWORD
          ? `Use at least ${MIN_PASSWORD} characters (${password.length} so far).`
          : undefined,
    };
    setProblems(found);
    if (found.name || found.email || found.password) return focusFirst(found);
    setBusy(true);
    const res = await authClient.signUp.email({ name: name.trim(), email: email.trim(), password });
    setBusy(false);
    if (res.error) setError(res.error.message || "Couldn't create the account.");
    else setStep("passkey");
  }

  async function addPasskey() {
    setBusy(true);
    setError(null);
    const res = await authClient.passkey.addPasskey({ name: deviceName() });
    setBusy(false);
    if (res?.error) setError(res.error.message || "The passkey wasn't saved. You can add one later in Settings.");
    else finish();
  }

  if (step === "passkey") {
    return (
      <AuthCard
        title="Add a passkey"
        subtitle="Sign in next time with Touch ID, Face ID or your security key — no password."
      >
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-line bg-hover p-3.5">
          <span className="grid size-9 place-items-center rounded-full bg-good-soft text-good">
            <Check className="size-4" />
          </span>
          <div className="text-[13px]">
            <p className="font-medium text-ink">Account created</p>
            <p className="text-muted">{email}</p>
          </div>
        </div>
        <FormError message={error} />
        <div className="mt-4 space-y-2.5">
          <Button variant="primary" size="lg" className="w-full" onClick={addPasskey} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Fingerprint />}
            Create a passkey on this device
          </Button>
          <Button variant="ghost" size="lg" className="w-full" onClick={finish} disabled={busy}>
            Skip for now <ArrowRight />
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle="Your analyses, memories and reports stay private to you.">
      <form onSubmit={createAccount} noValidate className="space-y-3.5">
        <Field
          id="name"
          label="Name"
          autoComplete="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setProblems((p) => ({ ...p, name: undefined }));
          }}
          error={problems.name}
        />
        <Field
          id="email"
          label="Work email"
          type="email"
          autoComplete="email"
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
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setProblems((p) => ({ ...p, password: undefined }));
          }}
          hint={`At least ${MIN_PASSWORD} characters.`}
          error={problems.password}
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          Continue
        </Button>
      </form>
      <p className="mt-6 text-center text-[13px] text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-accent-strong hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return "iPhone or iPad";
  if (/Mac/.test(ua)) return "Mac";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows PC";
  return "This device";
}
