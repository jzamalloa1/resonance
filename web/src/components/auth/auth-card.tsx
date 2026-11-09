import type { ComponentProps, ReactNode } from "react";
import { Input, Label } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <Panel strong className="p-7">
      <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
      <p className="mt-1.5 mb-6 text-[13.5px] text-muted">{subtitle}</p>
      {children}
    </Panel>
  );
}

export function Divider({ label }: { label: string }) {
  return (
    <div className="my-5 flex items-center gap-3 text-[11.5px] text-subtle">
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/**
 * A labelled input with its own line under it: the error when there is one,
 * else the hint. The forms check their fields themselves (`noValidate`), so
 * the browser's bubbles never show.
 */
export function Field({
  id,
  label,
  error,
  hint,
  className,
  ...input
}: ComponentProps<"input"> & { id: string; label: string; error?: string; hint?: string }) {
  const note = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={note}
        className={cn(error && "border-danger focus-visible:border-danger", className)}
        {...input}
      />
      {error ? (
        <p id={note} className="text-[11.5px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={note} className="text-[11.5px] text-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What's wrong with an email address, in words; nothing when it looks right. */
export function emailProblem(email: string): string | undefined {
  if (!email.trim()) return "Enter your email.";
  if (!EMAIL.test(email.trim())) return "That doesn't look like an email address.";
}

/** Puts the cursor in the first field with a problem. */
export function focusFirst(problems: Record<string, string | undefined>) {
  const id = Object.keys(problems).find((k) => problems[k]);
  if (id) document.getElementById(id)?.focus();
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
      {message}
    </p>
  );
}

/** Only same-site paths: `next` comes from the URL and must not redirect off-site. */
export function safeNext(next: string | null): string {
  return next?.startsWith("/") && !next.startsWith("//") ? next : "/explore";
}
